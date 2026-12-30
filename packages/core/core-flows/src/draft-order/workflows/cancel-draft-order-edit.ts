import {
  ChangeActionType,
  Modules,
  OrderChangeStatus,
} from "@medusajs/framework/utils"
import {
  createWorkflow,
  parallelize,
  transform,
  when,
  WorkflowData,
} from "@medusajs/framework/workflows-sdk"
import type { OrderChangeDTO, OrderDTO } from "@medusajs/framework/types"
import {
  createRemoteLinkStep,
  dismissRemoteLinkStep,
  useRemoteQueryStep,
} from "../../common"
import {
  deleteOrderChangesStep,
  deleteOrderShippingMethods,
  updateOrderTaxLinesWorkflow,
} from "../../order"
import { restoreDraftOrderShippingMethodsStep } from "../steps/restore-draft-order-shipping-methods"
import { validateDraftOrderChangeStep } from "../steps/validate-draft-order-change"
import { draftOrderFieldsForRefreshSteps } from "../utils/fields"
import { getNetChanges } from "../utils/net-changes"
import { acquireLockStep, releaseLockStep } from "../../locking"

export const cancelDraftOrderEditWorkflowId = "cancel-draft-order-edit"

/**
 * The details of the draft order edit to cancel.
 */
export interface CancelDraftOrderEditWorkflowInput {
  /**
   * The ID of the draft order to cancel the edit for.
   */
  order_id: string
}

const draftOrderFields = ["version", ...draftOrderFieldsForRefreshSteps]

/**
 * This workflow cancels a draft order edit. It's used by the
 * [Cancel Draft Order Edit Admin API Route](https://docs.medusajs.com/api/admin/draft-orders/cancel-edit).
 *
 * You can use this workflow within your customizations or your own custom workflows, allowing you to wrap custom logic around
 * cancelling a draft order edit.
 *
 * @example
 * const { result } = await cancelDraftOrderEditWorkflow(container)
 * .run({
 *   input: {
 *     order_id: "order_123",
 *   }
 * })
 *
 * @summary
 *
 * Cancel a draft order edit.
 */
export const cancelDraftOrderEditWorkflow = createWorkflow(
  cancelDraftOrderEditWorkflowId,
  function (input: WorkflowData<CancelDraftOrderEditWorkflowInput>) {
    acquireLockStep({
      key: input.order_id,
      timeout: 2,
      ttl: 10,
    })

    const order: OrderDTO & {
      promotions: {
        code: string
      }[]
    } = useRemoteQueryStep({
      entry_point: "orders",
      fields: draftOrderFields,
      variables: { id: input.order_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-query" })

    const orderChange: OrderChangeDTO = useRemoteQueryStep({
      entry_point: "order_change",
      fields: ["id", "status", "version", "actions.*"],
      variables: {
        filters: {
          order_id: input.order_id,
          status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
        },
      },
      list: false,
    }).config({ name: "order-change-query" })

    validateDraftOrderChangeStep({ order, orderChange })

    // Pagly: only what the edit did to the promotions is undone, and the rest of the links stay as they are. The
    // links are undone by id: one to a promotion deleted since has no code, and the next edit still has to work it out.
    const promotionLinks = transform(
      { orderChange, input },
      ({ orderChange, input }) => {
        const changes = getNetChanges(orderChange.actions, [
          ChangeActionType.PROMOTION_ADD,
          ChangeActionType.PROMOTION_REMOVE,
        ])
        // Added and taken off, or taken off and added again: the draft has it, or not, as before.
        const linksOf = (action: ChangeActionType) =>
          changes
            .filter(
              ({ first, last }) =>
                first.action === action && last.action === action
            )
            .map(({ id }) => ({
              [Modules.ORDER]: { order_id: input.order_id },
              [Modules.PROMOTION]: { promotion_id: id },
            }))

        return {
          added: linksOf(ChangeActionType.PROMOTION_ADD),
          removed: linksOf(ChangeActionType.PROMOTION_REMOVE),
        }
      }
    )

    dismissRemoteLinkStep(promotionLinks.added)
    createRemoteLinkStep(promotionLinks.removed)

    const shippingToRemove = transform(
      { orderChange, input },
      ({ orderChange }) => {
        return (orderChange.actions ?? [])
          .filter((a) => a.action === ChangeActionType.SHIPPING_ADD)
          .map(({ reference_id }) => reference_id)
      }
    )

    const shippingToRestore = transform(
      { order, orderChange },
      ({ order, orderChange }) => {
        // Pagly: a way to ship the edit added goes away with it, so there is nothing to put back on it.
        const methodIds = (order.shipping_methods ?? []).map(({ id }) => id)

        return getNetChanges(orderChange.actions, [
          ChangeActionType.SHIPPING_UPDATE,
        ])
          .filter(({ id }) => methodIds.includes(id))
          .map(({ id, first, last }) => ({
            id,
            before: {
              shipping_option_id: first.details?.old_shipping_option_id,
              amount: first.details?.old_amount,
              is_custom_amount: first.details?.old_is_custom_amount,
              is_tax_inclusive: first.details?.old_is_tax_inclusive,
            },
            after: {
              shipping_option_id: last.details?.new_shipping_option_id,
              amount: last.details?.new_amount,
              is_custom_amount: last.details?.new_is_custom_amount,
              is_tax_inclusive: last.details?.new_is_tax_inclusive,
            },
          }))
      }
    )

    parallelize(
      deleteOrderChangesStep({ ids: [orderChange.id] }),
      deleteOrderShippingMethods({ ids: shippingToRemove })
    )

    when(shippingToRestore, (methods) => !!methods?.length).then(() => {
      restoreDraftOrderShippingMethodsStep({
        shippingMethods: shippingToRestore as any,
      })

      // Pagly: each change worked its taxes out again.
      updateOrderTaxLinesWorkflow.runAsStep({
        input: {
          order_id: input.order_id,
          shipping_method_ids: transform(shippingToRestore, (methods) =>
            methods.map(({ id }) => id)
          ),
        },
      })
    })

    releaseLockStep({
      key: input.order_id,
    })
  }
)
