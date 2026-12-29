import {
  OrderChangeDTO,
  OrderDTO,
  PromotionDTO,
} from "@medusajs/framework/types"
import {
  ApplicationMethodAllocation,
  MedusaError,
} from "@medusajs/framework/utils"
import { createStep } from "@medusajs/framework/workflows-sdk"
import { throwIfOrderChangeIsNotActive } from "../utils/order-validation"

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
    input: { order_change_id: string; carry_over_promotions: boolean }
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
