import type {
  BigNumberInput,
  CampaignBudgetUsageContext,
  IOrderModuleService,
  IPromotionModuleService,
  UsageComputedActions,
} from "@medusajs/framework/types"
import { ChangeActionType, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

type Adjusted = {
  adjustments?:
    | ({
        code?: string | null
        promotion_id?: string | null
        amount: BigNumberInput
      } | null)[]
    | null
} | null

/**
 * The details of the draft order whose promotions' usage is registered.
 */
export interface RegisterDraftOrderUsageStepInput {
  /**
   * The draft order.
   */
  order: {
    id: string
    email?: string | null
    customer_id?: string | null
    items?: Adjusted[] | null
    shipping_methods?: Adjusted[] | null
  }
  /**
   * Whether a payment was already taken for the draft order. If so, the usage is
   * registered even when a promotion's limit would refuse it.
   */
  is_paid?: boolean
}

/**
 * One promotion's discount on a converted draft order, with where it was counted.
 */
export type DraftOrderPromotionUse = {
  promotion_id: string
  code: string
  amount: BigNumberInput
  /**
   * Whether the promotion had a limited number of uses.
   */
  limit: boolean
  /**
   * The budget of the promotion's campaign, if it had one.
   */
  budget_id: string | null
}

type RegisteredUsage = {
  uses: DraftOrderPromotionUse[]
  /**
   * Whom it was counted for.
   */
  context: CampaignBudgetUsageContext
}

const actionsOf = (uses: DraftOrderPromotionUse[]): UsageComputedActions[] =>
  uses.map(({ code, amount }) => ({ code, amount }))

export const registerDraftOrderUsageStepId = "register-draft-order-usage"
/**
 * This step registers the usage of a draft order's promotions, as completing a
 * cart does. It returns what it counted.
 */
export const registerDraftOrderUsageStep = createStep(
  registerDraftOrderUsageStepId,
  async (data: RegisterDraftOrderUsageStepInput, { container }) => {
    const { order } = data
    const service = container.resolve<IPromotionModuleService>(
      Modules.PROMOTION
    )

    const adjustments = [
      ...(order.items ?? []),
      ...(order.shipping_methods ?? []),
    ]
      .flatMap((line) => line?.adjustments ?? [])
      .flatMap((adjustment) =>
        adjustment?.promotion_id
          ? [{ ...adjustment, promotion_id: adjustment.promotion_id }]
          : []
      )
    const ids = [...new Set(adjustments.map((one) => one.promotion_id))]

    // By id: a code may have been renamed since the draft was made, or deleted
    // and given to another promotion.
    const promotions = ids.length
      ? await service.listPromotions(
          { id: ids },
          { relations: ["campaign", "campaign.budget"], take: ids.length }
        )
      : []
    const uses = adjustments.flatMap(
      ({ promotion_id, amount }): DraftOrderPromotionUse[] => {
        const promotion = promotions.find(({ id }) => id === promotion_id)
        return promotion?.code
          ? [
              {
                promotion_id,
                code: promotion.code,
                amount,
                limit: typeof promotion.limit === "number",
                budget_id: promotion.campaign?.budget?.id ?? null,
              },
            ]
          : []
      }
    )
    const context: CampaignBudgetUsageContext = {
      customer_id: order.customer_id ?? null,
      customer_email: order.email ?? null,
    }

    const registered: RegisteredUsage = { uses, context }

    if (uses.length && data.is_paid) {
      await service.registerPaidUsage(actionsOf(uses), context)
    } else if (uses.length) {
      await service.registerAgreedUsage(actionsOf(uses), context)
    }

    return new StepResponse(registered, registered)
  },
  async (registered, { container }) => {
    if (!registered?.uses.length) {
      return
    }

    await container
      .resolve<IPromotionModuleService>(Modules.PROMOTION)
      .revertUsage(actionsOf(registered.uses), registered.context)
  }
)

/**
 * The details of what a draft order's promotions were counted in.
 */
export interface RecordDraftOrderUsageStepInput extends RegisteredUsage {
  order_id: string
}

export const recordDraftOrderUsageStepId = "record-draft-order-usage"
/**
 * This step keeps, on a converted draft order, the usage that was registered for
 * it: its discounts, its email and its customer can change later, and there is
 * no cart to read them from.
 */
export const recordDraftOrderUsageStep = createStep(
  recordDraftOrderUsageStepId,
  async (data: RecordDraftOrderUsageStepInput, { container }) => {
    const uses = data.uses.filter(({ limit, budget_id }) => limit || budget_id)

    if (!uses.length) {
      return new StepResponse<void, string | null>(void 0, null)
    }

    // Applied, and of no version: nothing calculates with it, and undoing a
    // change of the order doesn't take it along.
    const action = await container
      .resolve<IOrderModuleService>(Modules.ORDER)
      .addOrderAction({
        order_id: data.order_id,
        action: ChangeActionType.PROMOTION_USE,
        details: { uses, ...data.context },
        applied: true,
      })

    return new StepResponse<void, string | null>(void 0, action.id)
  },
  async (id, { container }) => {
    if (!id) {
      return
    }

    await container
      .resolve<IOrderModuleService>(Modules.ORDER)
      .deleteOrderChangeActions([id])
  }
)
