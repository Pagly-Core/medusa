import {
  OrderChangeDTO,
  OrderDTO,
  PromotionDTO,
} from "@medusajs/framework/types"
import {
  WorkflowData,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { useRemoteQueryStep } from "../../common"
import { throwIfOrderChangeIsNotActive } from "../utils/order-validation"

import { computeAdjustmentsForPreviewWorkflow } from "./compute-adjustments-for-preview"
import { fieldsToComputeAdjustmentsForPreview } from "./order-edit/utils/fields"

/**
 * The data to set the carry over promotions flag for an order change.
 */
export type OnCarryPromotionsFlagSetWorkflowInput = {
  /**
   * The order change's ID.
   */
  order_change_id: string
  /**
   * Whether to carry over promotions to outbound exchange items.
   */
  carry_over_promotions: boolean
}

/** Pagly: the promotions are validated once it is known which ones stopped. */
const validateOrderChangeIsActiveStep = createStep(
  "validate-carry-promotions-order-change",
  async function ({ orderChange }: { orderChange: OrderChangeDTO }) {
    throwIfOrderChangeIsNotActive({ orderChange })
  }
)

const orderFields = [
  ...fieldsToComputeAdjustmentsForPreview,
  "promotions.application_method.*",
]

export const onCarryPromotionsFlagSetId = "on-carry-promotions-flag-set"

/**
 * This workflow toggles whether promotions are carried over to outbound items of an exchange.
 * It validates that the order change is an exchange and that it's active. It also validates that the promotion allocation
 * is valid for carrying over promotions. Finally, it computes adjustments for the order change
 * and either applies or removes promotion adjustments based on whether promotions are to be carried over.
 * 
 * This workflow is used by other workflows, such as the {@link updateOrderChangeWorkflow}.
 * 
 * You can use this workflow within your customizations or your own custom workflows, allowing you to 
 * set the carry over promotions flag for an order change in your custom flows.
 * 
 * @since 2.12.0
 *
 * @example
 * const { result } = await onCarryPromotionsFlagSet(container)
 * .run({
 *   input: {
 *     order_change_id: "orch_123",
 *     carry_over_promotions: true,
 *   }
 * })
 *
 * @summary
 *
 * Toggle carrying over promotions to outbound exchange items.
 */
export const onCarryPromotionsFlagSet = createWorkflow(
  onCarryPromotionsFlagSetId,
  function (
    input: WorkflowData<OnCarryPromotionsFlagSetWorkflowInput>
  ): WorkflowResponse<void> {
    const orderChange: OrderChangeDTO = useRemoteQueryStep({
      entry_point: "order_change",
      fields: [
        "id",
        "status",
        "version",
        "exchange_id",
        "claim_id",
        "return_id",
        "order_id",
        "canceled_at",
        "confirmed_at",
        "declined_at",
        "carry_over_promotions",
      ],
      variables: {
        filters: {
          id: input.order_change_id,
        },
      },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-change-query" })

    const order: OrderDTO & { promotions?: PromotionDTO[] } =
      useRemoteQueryStep({
        entry_point: "orders",
        fields: orderFields,
        variables: {
          id: orderChange.order_id,
        },
        list: false,
        throw_if_key_not_found: true,
      }).config({ name: "order-query" })

    validateOrderChangeIsActiveStep({ orderChange })

    const orderWithPromotions = transform({ order }, ({ order }) => {
      return {
        ...order,
        promotions: (order as any).promotions ?? [],
      } as OrderDTO & { promotions: PromotionDTO[] }
    })

    // Pagly: it refuses the promotions that can't be carried over, before it
    // writes anything, since it knows which ones stopped.
    computeAdjustmentsForPreviewWorkflow.runAsStep({
      input: {
        orderChange,
        order: orderWithPromotions,
        validate_promotions: true,
      },
    })

    return new WorkflowResponse(void 0)
  }
)
