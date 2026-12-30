import {
  IPaymentModuleService,
  Logger,
  PaymentDTO,
  PaymentSessionDTO,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * The data to authorize the payment session.
 */
export type AuthorizePaymentSessionStepInput = {
  /**
   * The ID of the payment session to authorize.
   */
  id: string
  /**
   * The context to authorize the payment session with.
   * This context is passed to the payment provider associated with the payment session.
   */
  context?: Record<string, unknown>
}

// Pagly: the bank's codes that are about the card or its owner, of the ones
// Pagly's acquiring service names (its DeclineCode table), with "05" (declined,
// no reason) and "83" (fraud). Pagly also says DECLINED for what somebody has
// to look at, which stays an error: the store isn't set up
// ("resource_not_found", "03", "58"), nobody answers ("91", "96"), or Pagly
// undid an approval ("00").
const CARD_REFUSED = new Set(
  "05 14 15 41 43 51 54 57 59 61 62 63 65 82 83 N7".split(" ")
)

/**
 * Pagly: whether the charge that threw `error` ended in the bank declining the
 * card. The payment module keeps the provider's answer on the session right
 * before it throws this one error: with any other, the session may hold the
 * answer of an earlier try.
 */
const declinedByTheBank = (
  error: unknown,
  session: PaymentSessionDTO | null
): boolean =>
  !!session &&
  (error as Error)?.message ===
    `Session: ${session.id} was not authorized with the provider.` &&
  session.data?.pagly_status === "DECLINED" &&
  CARD_REFUSED.has(String(session.data.decline_code))

export const authorizePaymentSessionStepId = "authorize-payment-session-step"
/**
 * This step authorizes a payment session.
 *
 * @example
 * const data = authorizePaymentSessionStep({
 *   id: "payses_123",
 *   context: {}
 * })
 */
export const authorizePaymentSessionStep = createStep(
  authorizePaymentSessionStepId,
  async (input: AuthorizePaymentSessionStepInput, { container }) => {
    let payment: PaymentDTO | null | undefined
    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    const paymentModule = container.resolve<IPaymentModuleService>(
      Modules.PAYMENT
    )

    if (!input.id) {
      return new StepResponse(null)
    }

    try {
      payment = await paymentModule.authorizePaymentSession(
        input.id,
        input.context || {}
      )
    } catch (e) {
      // Pagly: a declined card is a normal outcome, not an error to look at.
      const session = await paymentModule
        .retrievePaymentSession(input.id)
        .catch(() => null)
      if (declinedByTheBank(e, session)) {
        logger.warn(
          `Payment session ${input.id} was declined by the card's bank`
        )
      } else {
        logger.error(
          `Error was thrown trying to authorize payment session - ${input.id} - ${e}`
        )
      }
      // this implies the error is already a MedusaError, so we can throw it safely,
      if (MedusaError.isMedusaError(e)) {
        throw e
      }
      
    }

    const paymentSession = await paymentModule.retrievePaymentSession(
      input.id,
      {
        relations: ["payment", "payment.captures"],
      }
    )

    // If the payment authorization is deferred (e.g., bank transfer, payment link),
    // allow the workflow to proceed without a payment record.
    if (
      paymentSession.status === PaymentSessionStatus.PENDING_AUTHORIZATION
    ) {
      return new StepResponse(null)
    }

    // Throw a special error type when the status is requires_more as it requires a specific further action
    // from the consumer
    if (paymentSession.status === PaymentSessionStatus.REQUIRES_MORE) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_REQUIRES_MORE_ERROR,
        `More information is required for payment`
      )
    }

    // If any other error other than requires_more shows up, this usually requires the consumer to create a new payment session
    // This could also be a system error thats caused by invalid setup or a failure in connecting to external providers
    if (paymentSession.status !== PaymentSessionStatus.AUTHORIZED || !payment) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        `Payment authorization failed`
      )
    }

    return new StepResponse(paymentSession.payment)
  },
  // If payment or any other part of complete cart fails post payment step, we cancel any payments made
  async (payment, { container }) => {
    if (!payment) {
      return
    }

    const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    const paymentModule = container.resolve<IPaymentModuleService>(
      Modules.PAYMENT
    )

    // If the payment session status is requires_more, we don't have to revert the payment.
    // Return the same status for the cart completion to be re-run.
    if (
      payment.payment_session &&
      payment.payment_session.status === PaymentSessionStatus.REQUIRES_MORE
    ) {
      return
    }

    try {
      await paymentModule.cancelPayment(payment.id)
    } catch (e) {
      logger.error(
        `Error was thrown trying to cancel payment - ${payment.id} - ${e}`
      )
    }
  }
)
