import {
  BigNumberInput,
  OrderChangeDTO,
  OrderDTO,
  OrderPreviewDTO,
} from "@medusajs/framework/types"
import {
  ChangeActionType,
  deduplicate,
  MathBN,
  OrderChangeStatus,
  OrderEditWorkflowEvents,
  ReservationItemWorkflowEvents,
} from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  transform,
  WorkflowResponse,
  parallelize,
} from "@medusajs/framework/workflows-sdk"
import { reserveInventoryStep } from "../../../cart/steps/reserve-inventory"
import {
  prepareConfirmInventoryInput,
  requiredOrderFieldsForInventoryConfirmation,
} from "../../../cart/utils/prepare-confirm-inventory-input"
import {
  emitEventStep,
  useQueryGraphStep,
  useRemoteQueryStep,
} from "../../../common"
import { acquireLockStep, releaseLockStep } from "../../../locking"
import {
  deleteReservationsByLineItemsStep,
  updateReservationsStep,
} from "../../../reservation"
import { previewOrderChangeStep } from "../../steps"
import { confirmOrderChanges } from "../../steps/confirm-order-changes"
import { buildReservationsMap } from "../../utils/build-reservations-map"
import {
  throwIfIsCancelled,
  throwIfOrderChangeIsNotActive,
} from "../../utils/order-validation"
import { createOrUpdateOrderPaymentCollectionWorkflow } from "../create-or-update-order-payment-collection"
import { fieldsToRefreshOrderEdit } from "./utils/fields"
import {
  freeReservedStock,
  holdsReservations,
  lowerReservations,
} from "./utils/reservations"

/**
 * The data to validate that a requested order edit can be confirmed.
 */
export type ConfirmOrderEditRequestValidationStepInput = {
  /**
   * The order's details.
   */
  order: OrderDTO
  /**
   * The order change's details.
   */
  orderChange: OrderChangeDTO
}

/**
 * This step validates that a requested order edit can be confirmed.
 * If the order is canceled or the order change is not active, the step will throw an error.
 *
 * :::note
 *
 * You can retrieve an order and order change details using [Query](https://docs.medusajs.com/learn/fundamentals/module-links/query),
 * or [useQueryGraphStep](https://docs.medusajs.com/resources/references/medusa-workflows/steps/useQueryGraphStep).
 *
 * :::
 *
 * @example
 * const data = confirmOrderEditRequestValidationStep({
 *   order: {
 *     id: "order_123",
 *     // other order details...
 *   },
 *   orderChange: {
 *     id: "orch_123",
 *     // other order change details...
 *   }
 * })
 */
export const confirmOrderEditRequestValidationStep = createStep(
  "confirm-order-edit-request-validation",
  async function ({
    order,
    orderChange,
  }: ConfirmOrderEditRequestValidationStepInput) {
    throwIfIsCancelled(order, "Order")
    throwIfOrderChangeIsNotActive({ orderChange })
  }
)

/**
 * The data to confirm an order edit request.
 */
export type ConfirmOrderEditRequestWorkflowInput = {
  /**
   * The ID of the order to confirm the edit for.
   */
  order_id: string
  /**
   * The ID of the user confirming the edit.
   */
  confirmed_by?: string
}

const orderFields = deduplicate([
  ...requiredOrderFieldsForInventoryConfirmation,
  ...fieldsToRefreshOrderEdit,
])

export const confirmOrderEditRequestWorkflowId = "confirm-order-edit-request"
/**
 * This workflow confirms an order edit request. It's used by the
 * [Confirm Order Edit Admin API Route](https://docs.medusajs.com/api/admin/order-edits/confirm-order-edit).
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you to confirm an order edit
 * in your custom flow.
 *
 * @example
 * const { result } = await confirmOrderEditRequestWorkflow(container)
 * .run({
 *   input: {
 *     order_id: "order_123",
 *   }
 * })
 *
 * @summary
 *
 * Confirm an order edit request.
 */
export const confirmOrderEditRequestWorkflow = createWorkflow(
  confirmOrderEditRequestWorkflowId,
  function (
    input: ConfirmOrderEditRequestWorkflowInput
  ): WorkflowResponse<OrderPreviewDTO> {
    acquireLockStep({
      key: input.order_id,
      timeout: 2,
      ttl: 10,
    })

    const orderResult = useQueryGraphStep({
      entity: "order",
      fields: fieldsToRefreshOrderEdit,
      filters: { id: input.order_id },
      options: {
        throwIfKeyNotFound: true,
      },
    }).config({ name: "order-query" })

    const order = transform({ orderResult }, ({ orderResult }) => {
      return orderResult.data[0]
    })

    const orderChangeResult = useQueryGraphStep({
      entity: "order_change",
      fields: [
        "id",
        "status",
        "no_notification",
        "actions.id",
        "actions.order_id",
        "actions.return_id",
        "actions.action",
        "actions.details",
        "actions.reference",
        "actions.reference_id",
        "actions.internal_note",
      ],
      filters: {
        order_id: input.order_id,
        status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
      },
    }).config({ name: "order-change-query" })

    const orderChange = transform(
      { orderChangeResult },
      ({ orderChangeResult }) => {
        return orderChangeResult.data[0]
      }
    )

    confirmOrderEditRequestValidationStep({
      order,
      orderChange,
    })

    const orderPreview = previewOrderChangeStep(order.id)

    confirmOrderChanges({
      changes: [orderChange],
      orderId: order.id,
      confirmed_by: input.confirmed_by,
    })

    const { data: refreshedOrder } = useQueryGraphStep({
      entity: "order",
      fields: orderFields,
      filters: { id: input.order_id },
      options: {
        throwIfKeyNotFound: true,
        isList: false,
      },
    }).config({ name: "order-items-query" })

    // Pagly: what each line has reserved, and where.
    const previousItemIds = transform({ order }, ({ order }) =>
      (order.items ?? []).map(({ id }) => id)
    )
    const reservations = useRemoteQueryStep({
      entry_point: "reservations",
      fields: [
        "id",
        "line_item_id",
        "inventory_item_id",
        "location_id",
        "quantity",
        "raw_quantity",
        "allow_backorder",
      ],
      variables: { filters: { line_item_id: previousItemIds } },
    }).config({ name: "get-reservations" })

    const {
      variants,
      items,
      toRemoveReservationLineItemIds,
      toLowerReservations,
      reservedLocationIds,
    } = transform(
      {
        refreshedOrder,
        previousItemIds,
        orderPreview,
        orderChange,
        reservations,
      },
      ({
        refreshedOrder,
        previousItemIds,
        orderPreview,
        orderChange,
        reservations,
      }) => {
        const allItems: any[] = []
        const allVariants: any[] = []

        const backorderItemIds = new Set(
          (orderChange.actions ?? [])
            .filter(
              (a) =>
                a.action === ChangeActionType.ITEM_ADD &&
                a.details?.allow_backorder
            )
            .map((a) => a.details?.reference_id)
        )

        const reservationMap = buildReservationsMap(reservations)
        const reservedLocationIds: Record<string, string> = {}

        const currentItemIds = refreshedOrder.items.map(({ id }) => id)

        const removedItemIds = previousItemIds.filter(
          (id) => !currentItemIds.includes(id)
        )

        const updatedItemIds: string[] = []
        const toLowerReservations: { id: string; quantity: BigNumberInput }[] =
          []
        const freedReservations: Parameters<typeof freeReservedStock>[1] = []

        refreshedOrder.items.forEach((ordItem) => {
          const itemAction = orderPreview.items?.find(
            (item) =>
              item.id === ordItem.id &&
              item.actions?.find(
                (a) =>
                  a.action === ChangeActionType.ITEM_ADD ||
                  a.action === ChangeActionType.ITEM_UPDATE
              )
          )

          if (!itemAction) {
            return
          }

          const updateAction = itemAction.actions!.find(
            (a) => a.action === ChangeActionType.ITEM_UPDATE
          )

          const newQuantity: BigNumberInput =
            itemAction.raw_quantity ?? itemAction.quantity

          const reservationQuantity = MathBN.sub(
            newQuantity,
            // Pagly: the units that left are counted in the line's detail.
            ordItem.detail.raw_fulfilled_quantity
          )

          // Pagly: a price change asks nothing of the stock.
          const held = reservationMap.get(ordItem.id) ?? []
          const holds = holdsReservations(
            held,
            ordItem.variant,
            reservationQuantity
          )
          if (holds === "exactly") {
            return
          }

          // Pagly: with fewer to prepare, what it has reserved is lowered where
          // it is. Made again, it asked the stock for units that are its own,
          // and was refused when a count had left less than that.
          const lowered =
            holds === "enough" && MathBN.gt(reservationQuantity, 0)
              ? lowerReservations(held, ordItem.variant, reservationQuantity)
              : undefined
          if (lowered) {
            lowered.forEach(({ id, quantity, freed }) => {
              toLowerReservations.push({ id, quantity })
              freedReservations.push(freed)
            })
            return
          }

          if (updateAction) {
            updatedItemIds.push(ordItem.id)
          }

          // Pagly: nothing is left to prepare, so nothing to reserve.
          if (MathBN.lte(reservationQuantity, 0)) {
            return
          }

          if (held.length) {
            reservedLocationIds[ordItem.id] = held[0].location_id
          }

          allItems.push({
            id: ordItem.id,
            variant_id: ordItem.variant_id,
            quantity: reservationQuantity,
            // Pagly: a line reserved without stock can still be lowered.
            allow_backorder:
              backorderItemIds.has(ordItem.id) ||
              (holds === "enough" && held.some((r) => r.allow_backorder)),
          })
          allVariants.push(ordItem.variant)
        })

        const toRemoveReservationLineItemIds = [
          ...removedItemIds,
          ...updatedItemIds,
        ]

        return {
          // Pagly: those are deleted, or lowered, first, so that stock is free.
          variants: freeReservedStock(allVariants, [
            ...freedReservations,
            ...toRemoveReservationLineItemIds.flatMap(
              (id) => reservationMap.get(id) ?? []
            ),
          ]),
          items: allItems,
          toRemoveReservationLineItemIds,
          toLowerReservations,
          reservedLocationIds,
        }
      }
    )

    const formatedInventoryItems = transform(
      {
        input: {
          sales_channel_id: (refreshedOrder as any).sales_channel_id,
          variants,
          items,
        },
        // Pagly: a line stays reserved where it was, when it still fits.
        fulfillment_location_ids: reservedLocationIds,
      },
      prepareConfirmInventoryInput
    )

    const deletedReservationIds = deleteReservationsByLineItemsStep(
      toRemoveReservationLineItemIds
    )
    const loweredReservations = updateReservationsStep(toLowerReservations)
    const createdReservations = reserveInventoryStep(formatedInventoryItems)

    const {
      reservationDeletedEvents,
      reservationUpdatedEvents,
      reservationCreatedEvents,
    } = transform(
      {
        deletedReservationIds,
        loweredReservations,
        createdReservations,
        order,
      },
      ({
        deletedReservationIds,
        loweredReservations,
        createdReservations,
        order,
      }) => {
        return {
          reservationUpdatedEvents: loweredReservations.map(({ id }) => ({
            id,
            order_id: order.id,
          })),
          reservationDeletedEvents: (deletedReservationIds ?? []).map((id) => ({
            id,
            order_id: order.id,
          })),
          reservationCreatedEvents: (createdReservations ?? []).map(
            (reservation) => ({
              id: reservation.id,
              order_id: order.id,
            })
          ),
        }
      }
    )

    parallelize(
      emitEventStep({
        eventName: ReservationItemWorkflowEvents.DELETED,
        data: reservationDeletedEvents,
      }).config({ name: "emit-reservation-item-deleted" }),
      emitEventStep({
        eventName: ReservationItemWorkflowEvents.UPDATED,
        data: reservationUpdatedEvents,
      }).config({ name: "emit-reservation-item-updated" }),
      emitEventStep({
        eventName: ReservationItemWorkflowEvents.CREATED,
        data: reservationCreatedEvents,
      }).config({ name: "emit-reservation-item-created" })
    )

    createOrUpdateOrderPaymentCollectionWorkflow.runAsStep({
      input: {
        order_id: order.id,
      },
    })

    const eventData = transform(
      { order, orderChange },
      ({ order, orderChange }) => {
        return {
          order_id: order.id,
          actions: orderChange.actions,
          no_notification: orderChange.no_notification,
        }
      }
    )

    emitEventStep({
      eventName: OrderEditWorkflowEvents.CONFIRMED,
      data: eventData,
    })

    releaseLockStep({
      key: input.order_id,
    })

    return new WorkflowResponse(orderPreview)
  }
)
