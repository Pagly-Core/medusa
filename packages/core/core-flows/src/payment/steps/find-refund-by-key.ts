import {
  BigNumberInput,
  IPaymentModuleService,
  PaymentDTO,
  RefundDTO,
} from "@medusajs/framework/types"
import {
  MathBN,
  MedusaError,
  Modules,
  RefundStatus,
} from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export type FindRefundByKeyStepInput = {
  payment: Pick<PaymentDTO, "id" | "amount">
  amount?: BigNumberInput
  idempotency_key?: string
}

type FoundRefund = RefundDTO & { payment_id: string; status: RefundStatus }

/** Pagly: what tells a caller that its key stands for another refund. */
export const REFUND_KEY_REUSED = "refund_key_reused"

export const findRefundByKeyStepId = "find-refund-by-key"
/**
 * Pagly: the refund that was already asked for with this key, or null. The one
 * that failed isn't told: it counts for nothing until it is sent again.
 *
 * A key stands for one refund, of one payment and one amount. One that stands
 * for another is refused, even when that one failed: answering it with the
 * first refund would say that something was given back that wasn't.
 */
export const findRefundByKeyStep = createStep(
  findRefundByKeyStepId,
  async (
    { payment, amount, idempotency_key }: FindRefundByKeyStepInput,
    { container }
  ) => {
    if (!idempotency_key) {
      return new StepResponse(null)
    }

    const refunds = (await container
      .resolve<IPaymentModuleService>(Modules.PAYMENT)
      .listRefunds({ idempotency_key }, { withDeleted: true })) as FoundRefund[]

    const refuse = (what: "payment" | "amount"): never => {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `This refund was already sent for another ${what}. Read the order again to see what was refunded, and send a new refund with its own key.`,
        REFUND_KEY_REUSED
      )
    }

    const refund = refunds.find(({ payment_id }) => payment_id === payment.id)
    if (!refund) {
      return refunds.length ? refuse("payment") : new StepResponse(null)
    }
    if (!MathBN.eq(refund.amount, amount ?? payment.amount)) {
      refuse("amount")
    }

    return new StepResponse(
      refund.status === RefundStatus.FAILED
        ? null
        : { id: refund.id }
    )
  }
)
