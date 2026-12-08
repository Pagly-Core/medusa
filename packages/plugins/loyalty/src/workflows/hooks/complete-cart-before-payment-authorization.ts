import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { confirmCartCreditLinesWorkflow } from "../carts/workflows/confirm-cart-credit-lines"
import { IStoreCreditModuleService, PluginModule } from "../../types"

/**
 * Before the cart's payment is authorized, its gift card and store credit
 * lines are debited. When the completion fails after that (a declined or
 * timed-out charge), the undo releases exactly those debits, so each account
 * gets its part back once.
 *
 * Pagly: the undo releases the cart's debits by id (`releaseCartDebits`,
 * scoped to this cart). It used to cancel the sub-workflow with the
 * completion's transaction id, which isn't the sub-workflow's: the cancel
 * threw and the debits stayed. A debit an undo couldn't release (it failed, or
 * the process died) is released by the cart's next completion before it debits.
 */
;(completeCartWorkflow.hooks as any).beforePaymentAuthorization(
  async (data, stepContext) => {
    const { container, ...sharedContext } = stepContext
    const {
      input: { id: cart_id },
    } = data as { input: { id: string } }

    const { result } = await confirmCartCreditLinesWorkflow.run({
      input: { cart_id },
      container,
      context: { ...sharedContext, preventReleaseEvents: true },
    })

    const debitIds = (result ?? [])
      .map((transaction) => transaction?.id)
      .filter((id): id is string => typeof id === "string" && !!id)

    return new StepResponse(result, { cart_id, ids: debitIds })
  },
  async (taken, { container }) => {
    const { cart_id, ids } = (taken ?? {}) as { cart_id?: string; ids?: string[] }
    if (!cart_id || !Array.isArray(ids) || !ids.length) {
      return
    }

    const storeCredit = container.resolve(
      PluginModule.STORE_CREDIT
    ) as IStoreCreditModuleService

    await storeCredit.releaseCartDebits(cart_id, ids)
  }
)
