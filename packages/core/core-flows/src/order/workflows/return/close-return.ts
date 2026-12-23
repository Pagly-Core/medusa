import {
  BigNumberInput,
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
import { acquireLockStep, releaseLockStep } from "../../../locking"
import { previewOrderChangeStep, updateReturnsStep } from "../../steps"
import { confirmOrderChanges } from "../../steps/confirm-order-changes"
import { createOrderChangeStep } from "../../steps/create-order-change"
import { deleteReturnItemsStep } from "../../steps/return/delete-return-items"
import { updateReturnItemsStep } from "../../steps/return/update-return-items"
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
  orderReturn: ReturnDTO
}

/**
 * This step validates that a return can be closed.
 * If the order or return is canceled, or the return has nothing received or
 * nothing left to receive, the step will throw an error.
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

    const items = orderReturn.items ?? []

    if (!items.some((item) => MathBN.gt(item.received_quantity ?? 0, 0))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Can't close a return with nothing received: cancel it"
      )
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
 */
export function prepareReturnClosing({
  orderReturn,
}: {
  orderReturn: ReturnDTO
}) {
  const missing = new Map<string, BigNumberInput>()
  const itemsToUpdate: { id: string; quantity: BigNumberInput }[] = []
  const itemsToDelete: string[] = []

  for (const item of orderReturn.items ?? []) {
    const received = item.received_quantity ?? 0
    const left = MathBN.sub(item.quantity, received)

    if (MathBN.lte(left, 0)) {
      continue
    }

    missing.set(item.item_id, MathBN.add(missing.get(item.item_id) ?? 0, left))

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
  }
}

export const closeReturnWorkflowId = "close-return"
/**
 * This workflow closes a return that was received in part: what didn't arrive is no longer
 * expected, so it can be returned again, and the return ends as received. It's used by the
 * Close Return Admin API Route.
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
 * Close a return that was received in part.
 */
export const closeReturnWorkflow = createWorkflow(
  closeReturnWorkflowId,
  (
    input: WorkflowData<OrderWorkflow.CloseReturnWorkflowInput>
  ): WorkflowResponse<OrderPreviewDTO> => {
    acquireLockStep({
      key: input.return_id,
      timeout: 2,
      ttl: 10,
    })

    const orderReturn: ReturnDTO = useRemoteQueryStep({
      entry_point: "return",
      fields: ["id", "status", "order_id", "canceled_at", "items.*"],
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

    const returnUpdate = transform({ orderReturn }, ({ orderReturn }) => ({
      id: orderReturn.id,
      status: ReturnStatus.RECEIVED,
      received_at: new Date(),
    }))
    updateReturnsStep([returnUpdate])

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

    releaseLockStep({ key: input.return_id })

    return new WorkflowResponse(preview)
  }
)
