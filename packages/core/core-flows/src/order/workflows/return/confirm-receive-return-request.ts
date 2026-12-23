import {
  BigNumberInput,
  OrderChangeDTO,
  OrderDTO,
  OrderPreviewDTO,
  OrderReturnItemDTO,
  ReturnDTO,
} from "@medusajs/framework/types"
import {
  ChangeActionType,
  InventoryLevelWorkflowEvents,
  MathBN,
  MedusaError,
  OrderChangeStatus,
  OrderWorkflowEvents,
  ReturnStatus,
  deepFlatMap,
} from "@medusajs/framework/utils"
import {
  WorkflowResponse,
  createStep,
  createWorkflow,
  parallelize,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { emitEventStep, useRemoteQueryStep } from "../../../common"
import { adjustInventoryLevelsStep } from "../../../inventory/steps"
import {
  previewOrderChangeStep,
  updateReturnItemsStep,
  updateReturnsStep,
} from "../../steps"
import { confirmOrderChanges } from "../../steps/confirm-order-changes"
import { acquireOrderLockOf, releaseOrderLock } from "../../utils/order-lock"
import {
  throwIfIsCancelled,
  throwIfOrderChangeIsNotActive,
} from "../../utils/order-validation"
import { createOrUpdateOrderPaymentCollectionWorkflow } from "../create-or-update-order-payment-collection"

/**
 * The data to validate that a return receival can be confirmed.
 */
export type ConfirmReceiveReturnValidationStepInput = {
  /**
   * The order's details.
   */
  order: OrderDTO
  /**
   * The order return's details.
   */
  orderReturn: ReturnDTO
  /**
   * The order change's details.
   */
  orderChange: OrderChangeDTO
}

/**
 * This step validates that a return receival can be confirmed.
 * If the order or return is canceled, or the order change is not active, the step will throw an error.
 *
 * :::note
 *
 * You can retrieve an order, return, and order change details using [Query](https://docs.medusajs.com/learn/fundamentals/module-links/query),
 * or [useQueryGraphStep](https://docs.medusajs.com/resources/references/medusa-workflows/steps/useQueryGraphStep).
 *
 * :::
 *
 * @example
 * const data = confirmReceiveReturnValidationStep({
 *   order: {
 *     id: "order_123",
 *     // other order details...
 *   },
 *   orderReturn: {
 *     id: "return_123",
 *     // other order return details...
 *   },
 *   orderChange: {
 *     id: "orch_123",
 *     // other order change details...
 *   }
 * })
 */
export const confirmReceiveReturnValidationStep = createStep(
  "validate-confirm-return-receive",
  async function ({
    order,
    orderChange,
    orderReturn,
  }: ConfirmReceiveReturnValidationStepInput) {
    throwIfIsCancelled(order, "Order")
    throwIfIsCancelled(orderReturn, "Return")
    throwIfOrderChangeIsNotActive({ orderChange })

    // Pagly: the module checks against every return of the line together.
    const { exceeded } = prepareReceivedItems({ orderReturn, orderChange })
    if (exceeded.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cannot receive more items than what the return is for: item ${exceeded.join(
          ", "
        )}.`
      )
    }
  }
)

/**
 * Pagly: what each row of the return holds once the change is received: added to
 * the earlier receipts, and shared out between the rows of a line that is
 * returned for more than one reason. `received_quantity` includes the damaged.
 */
export function prepareReceivedItems({
  orderReturn,
  orderChange,
}: {
  orderReturn: ReturnDTO
  orderChange: OrderChangeDTO
}) {
  const rows = (orderReturn.items ?? []).map((item) => ({
    id: item.id,
    item_id: item.item_id,
    quantity: item.quantity,
    received_quantity: MathBN.convert(item.received_quantity ?? 0),
    damaged_quantity: MathBN.convert(item.damaged_quantity ?? 0),
  }))
  const changed = new Set<string>()
  const exceeded = new Set<string>()

  for (const action of orderChange.actions ?? []) {
    const isDamaged =
      action.action === ChangeActionType.RECEIVE_DAMAGED_RETURN_ITEM
    if (!isDamaged && action.action !== ChangeActionType.RECEIVE_RETURN_ITEM) {
      continue
    }

    const itemId = action.details!.reference_id as string
    let left = MathBN.convert(action.details!.quantity as BigNumberInput)

    for (const row of rows.filter((r) => r.item_id === itemId)) {
      const units = MathBN.min(
        left,
        MathBN.max(MathBN.sub(row.quantity, row.received_quantity), 0)
      )
      if (MathBN.lte(units, 0)) {
        continue
      }

      row.received_quantity = MathBN.add(row.received_quantity, units)
      if (isDamaged) {
        row.damaged_quantity = MathBN.add(row.damaged_quantity, units)
      }
      changed.add(row.id)
      left = MathBN.sub(left, units)
    }

    if (MathBN.gt(left, 0)) {
      exceeded.add(itemId)
    }
  }

  return {
    items: rows
      .filter((row) => changed.has(row.id))
      .map(({ id, received_quantity, damaged_quantity }) => ({
        id,
        received_quantity,
        damaged_quantity,
      })),
    isComplete: rows.every((row) =>
      MathBN.gte(row.received_quantity, row.quantity)
    ),
    exceeded: Array.from(exceeded),
  }
}

// Loop through the items in the return and prepare the inventory adjustment of items associated with each variant
export function prepareInventoryUpdate({ orderReturn, returnedQuantityMap }) {
  // Pagly: by inventory item, which two variants may share.
  const adjustments = new Map<string, BigNumberInput>()

  let hasManagedInventory = false
  let hasStockLocation = false

  const productVariantInventoryItems = new Map<string, any>()

  // Create the map of inventory item ids associated with each variant that have inventory management
  deepFlatMap(
    orderReturn.items,
    "item.variant.inventory_items.inventory.location_levels",
    ({ item, variant, inventory_items, location_levels }) => {
      // Pagly: what is damaged, or didn't come, needs no place.
      if (
        !variant?.manage_inventory ||
        !(item?.variant_id in returnedQuantityMap)
      ) {
        return
      }
      hasManagedInventory = true

      if (location_levels?.location_id !== orderReturn.location_id) {
        return
      }
      hasStockLocation = true

      if (!inventory_items) {
        return
      }

      const inventoryItemId = inventory_items.inventory_item_id

      const key = `${inventory_items.variant_id}:${inventoryItemId}`

      if (!productVariantInventoryItems.has(key)) {
        productVariantInventoryItems.set(key, {
          variant_id: inventory_items.variant_id,
          inventory_item_id: inventoryItemId,
          required_quantity: inventory_items.required_quantity,
        })
      }
    }
  )

  if (hasManagedInventory && !hasStockLocation) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      orderReturn.location_id
        ? `Cannot receive the Return at location ${orderReturn.location_id}`
        : "Set the location the return arrives at before receiving it"
    )
  }

  // Adjust the inventory of all inventory items of each variant in the return
  for (const [variantId, quantity] of Object.entries(returnedQuantityMap)) {
    const inventoryItemsByVariant = Array.from(
      productVariantInventoryItems.values()
    ).filter((i) => i.variant_id === variantId)

    for (const inventoryItem of inventoryItemsByVariant) {
      adjustments.set(
        inventoryItem.inventory_item_id,
        MathBN.add(
          adjustments.get(inventoryItem.inventory_item_id) ?? 0,
          MathBN.mult(quantity as number, inventoryItem.required_quantity)
        )
      )
    }
  }

  return Array.from(adjustments, ([inventory_item_id, adjustment]) => ({
    inventory_item_id,
    location_id: orderReturn.location_id as string,
    adjustment,
  }))
}

/**
 * The data to confirm a return receival request.
 */
export type ConfirmReceiveReturnRequestWorkflowInput = {
  /**
   * The ID of the return to confirm the receival for.
   */
  return_id: string
  /**
   * The ID of the user that's confirming the return receival.
   */
  confirmed_by?: string
}

export const confirmReturnReceiveWorkflowId = "confirm-return-receive"
/**
 * This workflow confirms a return receival request. It's used by the
 * [Confirm Return Receival Admin API Route](https://docs.medusajs.com/api/admin/returns/confirm-return-receival).
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you
 * to confirm a return receival in your custom flow.
 *
 * @example
 * const { result } = await confirmReturnReceiveWorkflow(container)
 * .run({
 *   input: {
 *     return_id: "return_123",
 *   }
 * })
 *
 * @summary
 *
 * Confirm a return receival request.
 */
export const confirmReturnReceiveWorkflow = createWorkflow(
  confirmReturnReceiveWorkflowId,
  function (
    input: ConfirmReceiveReturnRequestWorkflowInput
  ): WorkflowResponse<OrderPreviewDTO> {
    const lockedOrderId = acquireOrderLockOf("return", input.return_id)

    const orderReturn: ReturnDTO = useRemoteQueryStep({
      entry_point: "return",
      fields: [
        "id",
        "status",
        "order_id",
        "location_id",
        "canceled_at",
        "items.*",
        "items.item.variant_id",
        "items.item.variant.manage_inventory",
        "items.item.variant.inventory_items.inventory_item_id",
        "items.item.variant.inventory_items.required_quantity",
        "items.item.variant.inventory_items.inventory.location_levels.location_id",
      ],
      variables: { id: input.return_id },
      list: false,
      throw_if_key_not_found: true,
    })

    const order: OrderDTO = useRemoteQueryStep({
      entry_point: "orders",
      fields: ["id", "version", "canceled_at"],
      variables: { id: orderReturn.order_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-query" })

    const orderChange: OrderChangeDTO = useRemoteQueryStep({
      entry_point: "order_change",
      fields: [
        "id",
        "status",
        "actions.id",
        "actions.action",
        "actions.details",
        "actions.reference",
        "actions.reference_id",
        "actions.internal_note",
      ],
      variables: {
        filters: {
          order_id: orderReturn.order_id,
          return_id: orderReturn.id,
          status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
        },
      },
      list: false,
    }).config({ name: "order-change-query" })

    confirmReceiveReturnValidationStep({ order, orderReturn, orderChange })

    const { updateReturnItem, returnedQuantityMap, updateReturn } = transform(
      { orderChange, orderReturn },
      (data) => {
        const returnedQuantityMap: Record<string, BigNumberInput> = {}

        const retItems: OrderReturnItemDTO[] = data.orderReturn.items ?? []

        data.orderChange.actions.forEach((act) => {
          if (
            [
              ChangeActionType.RECEIVE_RETURN_ITEM,
              ChangeActionType.RECEIVE_DAMAGED_RETURN_ITEM,
            ].includes(act.action as ChangeActionType)
          ) {
            if (act.action === ChangeActionType.RECEIVE_RETURN_ITEM) {
              const itemId = act.details!.reference_id as string

              const variantId = (retItems as any).find(
                (i: any) => i.item_id === itemId
              )?.item?.variant_id

              if (!variantId) {
                return
              }

              const currentQuantity = returnedQuantityMap[variantId] ?? 0
              returnedQuantityMap[variantId] = MathBN.add(
                currentQuantity,
                act.details!.quantity as number
              )
            }
          }
        })

        const { items, isComplete } = prepareReceivedItems(data)

        const updateReturnData = isComplete
          ? { status: ReturnStatus.RECEIVED, received_at: new Date() }
          : { status: ReturnStatus.PARTIALLY_RECEIVED }

        const updateReturn = {
          id: data.orderReturn.id,
          ...updateReturnData,
        }

        return {
          updateReturnItem: items as any,
          returnedQuantityMap,
          updateReturn,
        }
      }
    )

    const inventoryAdjustment = transform(
      { orderReturn, input, returnedQuantityMap },
      prepareInventoryUpdate
    )

    const [, , , adjustedLevels] = parallelize(
      updateReturnsStep([updateReturn]),
      updateReturnItemsStep(updateReturnItem),
      confirmOrderChanges({
        changes: [orderChange],
        orderId: order.id,
        confirmed_by: input.confirmed_by,
      }),
      adjustInventoryLevelsStep(inventoryAdjustment)
    )

    const levelUpdatedEvents = transform(
      { adjustedLevels, order },
      ({ adjustedLevels, order }) => {
        return adjustedLevels.map((level) => ({
          id: level.id,
          order_id: order.id,
        }))
      }
    )

    parallelize(
      createOrUpdateOrderPaymentCollectionWorkflow.runAsStep({
        input: {
          order_id: order.id,
        },
      }),
      emitEventStep({
        eventName: OrderWorkflowEvents.RETURN_RECEIVED,
        data: {
          order_id: order.id,
          return_id: orderReturn.id,
        },
      }),
      emitEventStep({
        eventName: InventoryLevelWorkflowEvents.UPDATED,
        data: levelUpdatedEvents,
      }).config({ name: "emit-inventory-level-updated" })
    )

    const preview = previewOrderChangeStep(order.id)

    releaseOrderLock(lockedOrderId)

    return new WorkflowResponse(preview)
  }
)
