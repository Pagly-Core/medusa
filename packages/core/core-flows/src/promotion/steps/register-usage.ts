import {
  CampaignBudgetUsageContext,
  IPaymentModuleService,
  IPromotionModuleService,
  UsageComputedActions,
} from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

export const registerUsageStepId = "register-usage"

type RegisterUsageStepInput = {
  computedActions: UsageComputedActions[]
  registrationContext: CampaignBudgetUsageContext
  /**
   * The payment session of the cart that uses the promotions. If its payment was already
   * taken, the usage is recorded even when a promotion's limit or its status would refuse it.
   */
  payment_session_id?: string
}
/**
 * This step registers usage for a promotion.
 */
export const registerUsageStep = createStep(
  registerUsageStepId,
  async (data: RegisterUsageStepInput, { container }) => {
    if (!data.computedActions.length) {
      return new StepResponse(null, data)
    }

    const promotionModule = container.resolve<IPromotionModuleService>(
      Modules.PROMOTION
    )

    try {
      await promotionModule.registerUsage(
        data.computedActions,
        data.registrationContext
      )
    } catch (error) {
      // Pagly: a code that stopped working after the shopper paid doesn't
      // refuse the order. The provider says whether they paid.
      if (
        error?.type !== MedusaError.Types.NOT_ALLOWED ||
        !data.payment_session_id ||
        !(await container
          .resolve<IPaymentModuleService>(Modules.PAYMENT)
          .confirmPaymentSession(data.payment_session_id))
      ) {
        throw error
      }

      await promotionModule.registerPaidUsage(
        data.computedActions,
        data.registrationContext
      )
    }

    return new StepResponse(null, data)
  },
  async (revertData, { container }) => {
    if (!revertData?.computedActions.length) {
      return
    }

    const promotionModule = container.resolve<IPromotionModuleService>(
      Modules.PROMOTION
    )

    await promotionModule.revertUsage(
      revertData.computedActions,
      revertData.registrationContext
    )
  }
)
