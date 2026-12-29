import {
  BigNumberInput,
  CreateOrderCreditLineDTO,
} from "@medusajs/framework/types"
import {
  MathBN,
  MedusaError,
  Modules,
  OrderChangeStatus,
} from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { REFUND_KEY_REUSED } from "../../payment/steps/find-refund-by-key"

export type RefuseGivenCreditLinesStepInput = {
  order_id: string
  idempotency_key?: string
  credit_lines: Pick<CreateOrderCreditLineDTO, "amount">[]
}

/** Pagly: what tells a caller that its credit lines were already given. */
export const CREDIT_LINES_GIVEN = "credit_lines_given"

export const refuseGivenCreditLinesStepId = "refuse-given-credit-lines"
/**
 * Pagly: credit lines sent again with their key are given once. The key is kept
 * on the order change that wrote them, and this looks for it under the order's
 * lock. The caller tells the two refusals apart by their `code`: the same
 * amount was given already, another amount is another refund.
 */
export const refuseGivenCreditLinesStep = createStep(
  refuseGivenCreditLinesStepId,
  async (
    { order_id, idempotency_key, credit_lines }: RefuseGivenCreditLinesStepInput,
    { container }
  ) => {
    if (!idempotency_key) {
      return new StepResponse(undefined)
    }

    const changes = await container
      .resolve(Modules.ORDER)
      .listOrderChanges(
        {
          order_id,
          status: OrderChangeStatus.CONFIRMED,
        },
        { select: ["id", "metadata"], relations: ["actions"] }
      )
    const given = changes.find(
      ({ metadata }) => metadata?.idempotency_key === idempotency_key
    )
    if (!given) {
      return new StepResponse(undefined)
    }

    const actions = given.actions as { amount?: BigNumberInput | null }[]
    const isSame = MathBN.eq(
      MathBN.sum(0, ...actions.map(({ amount }) => amount ?? 0)),
      MathBN.sum(0, ...credit_lines.map(({ amount }) => amount))
    )

    throw isSame
      ? new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `These credit lines were already given.`,
          CREDIT_LINES_GIVEN
        )
      : new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `These credit lines were already sent for another amount. Read the order again to see what was given, and send new ones with their own key.`,
          REFUND_KEY_REUSED
        )
  }
)
