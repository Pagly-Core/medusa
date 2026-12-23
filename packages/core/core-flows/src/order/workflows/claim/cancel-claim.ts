import {
  FulfillmentDTO,
  OrderClaimDTO,
  OrderWorkflow,
  ReturnDTO,
} from "@medusajs/framework/types"
import {
  MathBN,
  MedusaError,
  ReservationItemWorkflowEvents,
} from "@medusajs/framework/utils"
import {
  WorkflowData,
  createStep,
  createWorkflow,
  parallelize,
  transform,
  when,
} from "@medusajs/framework/workflows-sdk"
import { emitEventStep, useRemoteQueryStep } from "../../../common"
import { deleteReservationsByLineItemsStep } from "../../../reservation/steps/delete-reservations-by-line-items"
import { cancelOrderClaimStep } from "../../steps"
import { acquireOrderLockOf, releaseOrderLock } from "../../utils/order-lock"
import { throwIfIsCancelled } from "../../utils/order-validation"
import { createOrUpdateOrderPaymentCollectionWorkflow } from "../create-or-update-order-payment-collection"
import { cancelReturnWorkflow } from "../return/cancel-return"

/**
 * The data to validate the cancelation of a confirmed order claim.
 */
export type CancelClaimValidateOrderStepInput = {
  /**
   * The order claim's details.
   */
  orderClaim: OrderClaimDTO
  /**
   * The order claim's return details.
   */
  orderReturn: ReturnDTO & { fulfillments: FulfillmentDTO[] }
  /**
   * The cancelation details.
   */
  input: OrderWorkflow.CancelOrderClaimWorkflowInput
}

/**
 * This step validates that a confirmed claim can be canceled. If the claim is canceled,
 * or the claim's fulfillments are not canceled, the step will throw an error.
 *
 * :::note
 *
 * You can retrieve an order claim's details using [Query](https://docs.medusajs.com/learn/fundamentals/module-links/query),
 * or [useQueryGraphStep](https://docs.medusajs.com/resources/references/medusa-workflows/steps/useQueryGraphStep).
 *
 * :::
 *
 * @example
 * const data = cancelClaimValidateOrderStep({
 *   orderClaim: {
 *     id: "claim_123",
 *     // other order claim details...
 *   },
 *   input: {
 *     claim_id: "claim_123",
 *   }
 * })
 */
export const cancelClaimValidateOrderStep = createStep(
  "validate-claim",
  ({ orderClaim, orderReturn }: CancelClaimValidateOrderStepInput) => {
    // Pagly: without a return of its own, the query answers with any other.
    const orderReturn_ = (orderClaim.return_id ? orderReturn : undefined) as
      | (ReturnDTO & { fulfillments: FulfillmentDTO[] })
      | undefined

    throwIfIsCancelled(orderClaim, "Claim")

    const throwErrorIf = (
      arr: unknown[],
      pred: (obj: any) => boolean,
      message: string
    ) => {
      if (arr?.some(pred)) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
      }
    }

    const notCanceled = (o) => !o.canceled_at

    throwErrorIf(
      orderReturn_?.fulfillments ?? [],
      notCanceled,
      "All fulfillments must be canceled before canceling a claim"
    )

    // Pagly: refused before anything is undone. The return's own refusal came
    // after, and left it canceled.
    throwErrorIf(
      orderReturn_?.items ?? [],
      (item) => MathBN.gt(item.received_quantity, 0),
      "Can't cancel a return which has returned items"
    )
  }
)

export const cancelOrderClaimWorkflowId = "cancel-claim"
/**
 * This workflow cancels a confirmed order claim. It's used by the
 * [Cancel Claim API Route](https://docs.medusajs.com/api/admin/claims/cancel-a-claim).
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you to cancel a claim
 * for an order in your custom flows.
 *
 * @example
 * const { result } = await cancelOrderClaimWorkflow(container)
 * .run({
 *   input: {
 *     claim_id: "claim_123",
 *   }
 * })
 *
 * @summary
 *
 * Cancel a confirmed order claim.
 */
export const cancelOrderClaimWorkflow = createWorkflow(
  cancelOrderClaimWorkflowId,
  (
    input: WorkflowData<OrderWorkflow.CancelOrderClaimWorkflowInput>
  ): WorkflowData<void> => {
    const lockedOrderId = acquireOrderLockOf("order_claim", input.claim_id)

    const orderClaim: OrderClaimDTO = useRemoteQueryStep({
      entry_point: "order_claim",
      fields: [
        "id",
        "order_id",
        "return_id",
        "canceled_at",
        "additional_items.item_id",
      ],
      variables: { id: input.claim_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "claim-query" })

    const orderReturn: ReturnDTO & { fulfillments: FulfillmentDTO[] } =
      useRemoteQueryStep({
        entry_point: "return",
        fields: [
          "id",
          "canceled_at",
          "items.id",
          "items.received_quantity",
          "fulfillments.canceled_at",
        ],
        variables: { id: orderClaim.return_id },
        list: false,
      }).config({ name: "return-query" })

    cancelClaimValidateOrderStep({ orderClaim, orderReturn, input })

    const lineItemIds = transform({ orderClaim }, ({ orderClaim }) => {
      return orderClaim.additional_items?.map((i) => i.item_id)
    })

    const [, deletedReservationIds] = parallelize(
      cancelOrderClaimStep({
        claim_id: orderClaim.id,
        order_id: orderClaim.order_id,
        canceled_by: input.canceled_by,
      }),
      deleteReservationsByLineItemsStep(lineItemIds)
    )

    const reservationDeletedEvents = transform(
      { deletedReservationIds, orderClaim },
      ({ deletedReservationIds, orderClaim }) => {
        return (deletedReservationIds ?? []).map((id) => ({
          id,
          order_id: orderClaim.order_id,
        }))
      }
    )

    emitEventStep({
      eventName: ReservationItemWorkflowEvents.DELETED,
      data: reservationDeletedEvents,
    })

    // Pagly: its return may have been canceled on its own.
    when({ orderClaim, orderReturn }, ({ orderClaim, orderReturn }) => {
      return !!orderClaim.return_id && !orderReturn.canceled_at
    }).then(() => {
      cancelReturnWorkflow.runAsStep({
        input: {
          return_id: orderClaim.return_id!,
          no_notification: input.no_notification,
        },
      })
    })

    // Pagly: the order owes again what it did before.
    createOrUpdateOrderPaymentCollectionWorkflow.runAsStep({
      input: { order_id: orderClaim.order_id },
    })

    releaseOrderLock(lockedOrderId)
  }
)
