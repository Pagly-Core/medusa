import {
  OrderChangeDTO,
  OrderDTO,
  PromotionDTO,
} from "@medusajs/framework/types"
import {
  ApplicationMethodAllocation,
  MedusaError,
} from "@medusajs/framework/utils"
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

/**
 * This step validates that the order change is an exchange and validates that
 * the promotion allocation is valid for carrying over promotions.
 *
 * :::note
 *
 * You can retrieve details of the order and order change using [Query](https://docs.medusajs.com/learn/fundamentals/module-links/query),
 * or [useQueryGraphStep](https://docs.medusajs.com/resources/references/medusa-workflows/steps/useQueryGraphStep).
 *
 * :::
 * 
 * @since 2.12.0
 *
 * @example
 * const data = validateCarryPromotionsFlagStep({
 *   order: {
 *     id: "order_123",
 *     // other order details...
 *   },
 *   orderChange: {
 *     id: "orch_123",
 *     // other order change details...
 *   },
 *   input: {
 *     order_change_id: "orch_123",
 *     carry_over_promotions: true,
 *   }
 * })
 */
export const validateCarryPromotionsFlagStep = createStep(
  "validate-carry-promotions-flag",
  async function ({
    orderChange,
    order,
    input,
    stoppedPromotionIds,
  }: {
    orderChange: OrderChangeDTO
    order: OrderDTO & { promotions?: (PromotionDTO | null)[] }
    input: OnCarryPromotionsFlagSetWorkflowInput
    /** The promotions that stopped since the order was placed. */
    stoppedPromotionIds?: string[]
  }) {
    // Validate order change is active
    throwIfOrderChangeIsNotActive({ orderChange })

    // we don't need to validate promotion since we will be resetting the adjustments
    if (!input.carry_over_promotions) {
      return
    }

    // Pagly: a promotion that stopped since (one deleted is null) gives nothing
    // to what the change adds, so its allocation doesn't matter.
    const promotions = (order.promotions ?? []).filter(
      (promotion): promotion is PromotionDTO =>
        !!promotion && !stoppedPromotionIds?.includes(promotion.id)
    )

    // Validate promotion allocation if promotions exist
    if (promotions.length > 0) {
      const invalidPromotions: string[] = []

      for (const promotion of promotions) {
        const applicationMethod = (promotion as any).application_method

        if (!applicationMethod) {
          continue
        }

        const allocation = applicationMethod.allocation
        const type = applicationMethod.type

        if (
          allocation !== ApplicationMethodAllocation.ACROSS &&
          allocation !== ApplicationMethodAllocation.EACH
        ) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Promotion ${
              promotion.code || promotion.id
            } has invalid allocation. Only promotions with EACH or ACROSS allocation can be carried over to outbound exchange items.`
          )
        }

        // For fixed promotions, allocation must be EACH
        if (
          type === "fixed" &&
          allocation !== ApplicationMethodAllocation.EACH
        ) {
          invalidPromotions.push(promotion.code || promotion.id)
        }

        // For percentage promotions, allocation must be EACH or ACROSS
        if (
          type === "percentage" &&
          allocation !== ApplicationMethodAllocation.EACH &&
          allocation !== ApplicationMethodAllocation.ACROSS
        ) {
          invalidPromotions.push(promotion.code || promotion.id)
        }
      }

      if (invalidPromotions.length > 0) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Promotions with codes ${invalidPromotions.join(
            ", "
          )} have invalid allocation. Fixed promotions must have EACH allocation, and percentage promotions must have EACH or ACROSS allocation.`
        )
      }
    }
  }
)

/** Pagly: the adjustments are computed before the promotions are validated. */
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

    // Pagly: it says which promotions stopped, and those aren't refused. If one
    // still on is, what it wrote is undone.
    const stoppedPromotionIds = computeAdjustmentsForPreviewWorkflow.runAsStep({
      input: {
        orderChange,
        order: orderWithPromotions,
      },
    })

    validateCarryPromotionsFlagStep({
      orderChange,
      order,
      input,
      stoppedPromotionIds,
    })

    return new WorkflowResponse(void 0)
  }
)
