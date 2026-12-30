import type { OrderDTO, OrderPreviewDTO } from "@medusajs/framework/types"
import {
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  getActionsToComputeFromPromotionsStep,
  prepareAdjustmentsFromPromotionActionsStep,
} from "../../cart"
import { useRemoteQueryStep } from "../../common"
import { prepareOrderComputeActionContextStep } from "../../order/workflows/order-edit/utils/prepare-order-compute-action-context"
import { createDraftOrderShippingMethodAdjustmentsStep } from "../steps/create-draft-order-shipping-method-adjustments"
import { removeDraftOrderShippingMethodAdjustmentsStep } from "../steps/remove-draft-order-shipping-method-adjustments"
import { draftOrderFieldsForRefreshSteps } from "../utils/fields"

export const refreshDraftOrderShippingAdjustmentsWorkflowId =
  "refresh-draft-order-shipping-adjustments"

/**
 * The details of the draft order whose shipping discounts should be refreshed.
 */
export interface RefreshDraftOrderShippingAdjustmentsWorkflowInput {
  /**
   * The ID of the draft order.
   */
  order_id: string
}

/**
 * Pagly: works out the discounts of a draft order's shipping again, on the
 * prices it has now, outside of an edit. As in an edit, only while the draft
 * has a promotion; its products' discounts are left as they are.
 */
export const refreshDraftOrderShippingAdjustmentsWorkflow = createWorkflow(
  refreshDraftOrderShippingAdjustmentsWorkflowId,
  function (
    input: WorkflowData<RefreshDraftOrderShippingAdjustmentsWorkflowInput>
  ) {
    const order: OrderDTO & {
      promotions?: ({ code?: string } | null)[]
    } = useRemoteQueryStep({
      entry_point: "orders",
      fields: ["version", ...draftOrderFieldsForRefreshSteps],
      variables: { id: input.order_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "shipping-adjustments-order-query" })

    when({ order }, ({ order }) => !!order.promotions?.length).then(() => {
      const actions = getActionsToComputeFromPromotionsStep({
        computeActionContext: prepareOrderComputeActionContextStep({
          order,
          previewedOrder: order as unknown as OrderPreviewDTO,
        }),
        promotionCodesToApply: transform({ order }, ({ order }) =>
          order.promotions!.flatMap((one) => one?.code ?? [])
        ),
      })
      const { shippingMethodAdjustmentsToCreate } =
        prepareAdjustmentsFromPromotionActionsStep({ actions })

      const changes = transform(
        { order, shippingMethodAdjustmentsToCreate },
        ({ order, shippingMethodAdjustmentsToCreate }) => ({
          remove: (order.shipping_methods ?? []).flatMap(({ adjustments }) =>
            (adjustments ?? []).map(({ id }) => id)
          ),
          create: shippingMethodAdjustmentsToCreate.map((adjustment) => ({
            ...adjustment,
            version: order.version,
          })),
        })
      )

      removeDraftOrderShippingMethodAdjustmentsStep({
        shippingMethodAdjustmentIdsToRemove: changes.remove,
      })
      createDraftOrderShippingMethodAdjustmentsStep({
        shippingMethodAdjustmentsToCreate: changes.create,
      })
    })

    return new WorkflowResponse(void 0)
  }
)
