import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { createOrderCreditLinesWorkflow } from "@medusajs/medusa/core-flows"
import { refundCreditLinesWorkflow } from "../orders/workflows/refund-credit-lines"

/**
 * An order's new store credit lines are refunded to the customer's store
 * credit.
 *
 * Pagly: no undo. Only the order's lock is let go after the hook, and that never
 * fails, so nothing can roll it back; the undo it had (a cancel by the parent's
 * transaction id, which would always throw) could never run.
 */
;(createOrderCreditLinesWorkflow.hooks as any).creditLinesCreated(
  async (data, stepContext) => {
    const { container, ...sharedContext } = stepContext
    const { credit_lines: createdCreditLines } = data

    const transaction = await refundCreditLinesWorkflow.run({
      input: {
        order_id: data.order_id,
        credit_lines: createdCreditLines,
      },
      container,
      context: { ...sharedContext },
      throwOnError: true,
    })

    const { result } = transaction

    return new StepResponse(result)
  }
)
