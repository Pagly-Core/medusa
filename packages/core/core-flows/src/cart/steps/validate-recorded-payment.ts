import type { IPaymentModuleService } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

/**
 * The payment session to validate the recorded payment of.
 */
export interface ValidateRecordedPaymentStepInput {
  /**
   * The ID of the cart's payment session, if it has one.
   */
  payment_session_id?: string
  /**
   * The ID of the order already placed for the cart, if any.
   */
  order_id?: string
}

export const validateRecordedPaymentStepId = "validate-recorded-payment"
/**
 * This step validates that a payment recorded by an earlier attempt to complete the cart still
 * stands. If it was canceled or refunded since, the step throws an error, as the cart has to be
 * paid again. It validates nothing when the cart has an order already, or no recorded payment.
 *
 * @example
 * const data = validateRecordedPaymentStep({
 *   payment_session_id: "payses_123"
 * })
 */
export const validateRecordedPaymentStep = createStep(
  validateRecordedPaymentStepId,
  async (data: ValidateRecordedPaymentStepInput, { container }) => {
    if (!data.payment_session_id || data.order_id) {
      return new StepResponse(void 0)
    }

    const paymentModule = container.resolve<IPaymentModuleService>(
      Modules.PAYMENT
    )
    const session = await paymentModule.retrievePaymentSession(
      data.payment_session_id,
      { select: ["id"], relations: ["payment"] }
    )

    if (
      session.payment &&
      !(await paymentModule.confirmPaymentSession(session.id))
    ) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        `Payment authorization failed`
      )
    }

    return new StepResponse(void 0)
  }
)
