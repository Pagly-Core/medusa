import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { confirmCartCreditLinesWorkflow } from "../carts/workflows/confirm-cart-credit-lines"
import { IStoreCreditModuleService, PluginModule } from "../../types"

/**
 * Before the cart's payment is authorized, its gift card and store credit
 * lines are debited. When the completion fails after that (a declined or
 * timed-out charge), the undo deletes exactly those debits, so each account
 * gets its part back once.
 *
 * Pagly: the undo deletes the debits by id. It used to cancel the
 * sub-workflow by the completion's transaction id, which isn't kept once the
 * sub-workflow ends: the cancel threw and the debits stayed.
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

    return new StepResponse(result, debitIds)
  },
  async (debitIds, { container }) => {
    if (!Array.isArray(debitIds) || !debitIds.length) {
      return
    }

    const storeCredit = container.resolve(
      PluginModule.STORE_CREDIT
    ) as IStoreCreditModuleService

    await storeCredit.deleteTransactions(debitIds)
  }
)
