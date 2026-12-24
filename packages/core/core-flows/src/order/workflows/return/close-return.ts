import {
  BigNumberInput,
  FulfillmentDTO,
  OrderDTO,
  OrderPreviewDTO,
  OrderWorkflow,
  ReturnDTO,
} from "@medusajs/framework/types"
import {
  ChangeActionType,
  MathBN,
  MedusaError,
  OrderWorkflowEvents,
  ReturnStatus,
} from "@medusajs/framework/utils"
import {
  WorkflowData,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { emitEventStep, useRemoteQueryStep } from "../../../common"
import { previewOrderChangeStep, updateReturnsStep } from "../../steps"
import { confirmOrderChanges } from "../../steps/confirm-order-changes"
import { createOrderChangeStep } from "../../steps/create-order-change"
import { deleteReturnItemsStep } from "../../steps/return/delete-return-items"
import { updateReturnItemsStep } from "../../steps/return/update-return-items"
import { acquireOrderLockOf, releaseOrderLock } from "../../utils/order-lock"
import { throwIfIsCancelled } from "../../utils/order-validation"
import { createOrUpdateOrderPaymentCollectionWorkflow } from "../create-or-update-order-payment-collection"

/**
 * The data to validate that a return can be closed.
 */
export type CloseReturnValidationStepInput = {
  /**
   * The order's details.
   */
  order: OrderDTO
  /**
   * The order return's details.
   */
  orderReturn: ReturnDTO & { fulfillments?: FulfillmentDTO[] }
}

const hasReceived = (orderReturn: ReturnDTO) =>
  (orderReturn.items ?? []).some((item) =>
    MathBN.gt(item.received_quantity ?? 0, 0)
  )

/**
 * This step validates that a return can be closed.
 * If the order or return is canceled, or the return has nothing left to receive,
 * the step will throw an error. It also does when nothing was received, unless a
 * shipment of the return was sent and none is still to be sent: a return can't be
 * canceled once its shipment was sent.
 *
 * @example
 * const data = closeReturnValidationStep({
 *   order: {
 *     id: "order_123",
 *     // other order details...
 *   },
 *   orderReturn: {
 *     id: "return_123",
 *     // other order return details...
 *   },
 * })
 */
export const closeReturnValidationStep = createStep(
  "validate-close-return",
  async function ({ order, orderReturn }: CloseReturnValidationStepInput) {
    throwIfIsCancelled(order, "Order")
    throwIfIsCancelled(orderReturn, "Return")

    if (!hasReceived(orderReturn)) {
      const live = (orderReturn.fulfillments ?? []).filter(
        (fulfillment) => !fulfillment.canceled_at
      )
      // Those the fulfillment module doesn't cancel.
      const sent = live.filter(
        (fulfillment) => fulfillment.shipped_at || fulfillment.delivered_at
      )

      if (orderReturn.status !== ReturnStatus.REQUESTED || !sent.length) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Can't close a return with nothing received: cancel it"
        )
      }

      if (sent.length < live.length) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Can't close a return with a shipment still to be sent: cancel that shipment"
        )
      }

      return
    }

    if (orderReturn.status !== ReturnStatus.PARTIALLY_RECEIVED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Can't close a return that was already received"
      )
    }
  }
)

/**
 * What closing a return changes: the units of each line that are no longer
 * expected, the rows that end with what arrived, and those nothing arrived of.
 * When nothing arrived at all, it ends as canceled and its rows stay, as when a
 * return is canceled.
 */
export function prepareReturnClosing({
  orderReturn,
}: {
  orderReturn: ReturnDTO
}) {
  const missing = new Map<string, BigNumberInput>()
  const itemsToUpdate: { id: string; quantity: BigNumberInput }[] = []
  const itemsToDelete: string[] = []
  const lost = !hasReceived(orderReturn)

  for (const item of orderReturn.items ?? []) {
    const received = item.received_quantity ?? 0
    const left = MathBN.sub(item.quantity, received)

    if (MathBN.lte(left, 0)) {
      continue
    }

    missing.set(item.item_id, MathBN.add(missing.get(item.item_id) ?? 0, left))

    if (lost) {
      continue
    }

    if (MathBN.gt(received, 0)) {
      itemsToUpdate.push({ id: item.id, quantity: received })
    } else {
      itemsToDelete.push(item.id)
    }
  }

  return {
    actions: Array.from(missing, ([reference_id, quantity]) => ({
      action: ChangeActionType.CANCEL_RETURN_ITEM,
      order_id: orderReturn.order_id,
      return_id: orderReturn.id,
      reference: "return",
      reference_id: orderReturn.id,
      details: { reference_id, quantity },
    })),
    itemsToUpdate,
    itemsToDelete,
    returnUpdate: {
      id: orderReturn.id,
      ...(lost
        ? { status: ReturnStatus.CANCELED, canceled_at: new Date() }
        : { status: ReturnStatus.RECEIVED, received_at: new Date() }),
    },
  }
}

export const closeReturnWorkflowId = "close-return"
/**
 * This workflow closes a return that was received in part: what didn't arrive is no longer
 * expected, so it can be returned again, and the return ends as received. It's used by the
 * Close Return Admin API Route.
 *
 * It also closes a return with nothing received whose shipment was sent and never arrived. That
 * one ends as canceled: its items stay in it, its shipment stays as sent, and what it was charged
 * for shipping stays in the order. If the items arrive later, they are received with a new return,
 * except a claim's: the claim still counts them as kept, so a new return of them is refused.
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you
 * to close a return in your custom flow.
 *
 * @example
 * const { result } = await closeReturnWorkflow(container)
 * .run({
 *   input: {
 *     return_id: "return_123",
 *   }
 * })
 *
 * @summary
 *
 * Close a return that was received in part, or whose shipment was lost.
 */
export const closeReturnWorkflow = createWorkflow(
  closeReturnWorkflowId,
  (
    input: WorkflowData<OrderWorkflow.CloseReturnWorkflowInput>
  ): WorkflowResponse<OrderPreviewDTO> => {
    const orderLock = acquireOrderLockOf("return", input.return_id)

    const orderReturn: ReturnDTO & { fulfillments: FulfillmentDTO[] } =
      useRemoteQueryStep({
        entry_point: "return",
        fields: [
          "id",
          "status",
          "order_id",
          "canceled_at",
          "items.*",
          "fulfillments.shipped_at",
          "fulfillments.delivered_at",
          "fulfillments.canceled_at",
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

    closeReturnValidationStep({ order, orderReturn })

    const closing = transform({ orderReturn }, prepareReturnClosing)

    // Another change open on the order refuses here.
    const orderChange = createOrderChangeStep({
      order_id: order.id,
      return_id: orderReturn.id,
      created_by: input.closed_by,
      actions: closing.actions,
    })

    confirmOrderChanges({
      changes: [orderChange],
      orderId: order.id,
      confirmed_by: input.closed_by,
    })

    updateReturnItemsStep(closing.itemsToUpdate)
    deleteReturnItemsStep({ ids: closing.itemsToDelete })

    updateReturnsStep([closing.returnUpdate])

    createOrUpdateOrderPaymentCollectionWorkflow.runAsStep({
      input: { order_id: order.id },
    })

    emitEventStep({
      eventName: OrderWorkflowEvents.RETURN_CLOSED,
      data: {
        order_id: order.id,
        return_id: orderReturn.id,
        no_notification: input.no_notification,
      },
    })

    const preview = previewOrderChangeStep(order.id)

    releaseOrderLock(orderLock)

    return new WorkflowResponse(preview)
  }
)
