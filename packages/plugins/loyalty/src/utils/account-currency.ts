import { MedusaError } from "@medusajs/framework/utils"

/** What the storefront knows the refusal by, in its message as the checkout's own. */
const CREDITS_CHANGED = "credits_changed"

/**
 * Pagly: the ledger holds numbers alone, so an amount in another currency
 * would be taken as if it were in the account's. Refuses it.
 */
export const assertAccountCurrency = (
  account: { currency_code: string },
  currency_code: string
) => {
  if (account.currency_code.toLowerCase() !== currency_code.toLowerCase()) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Store credit in ${account.currency_code} can't pay an amount in ${currency_code} (payment.credits:${CREDITS_CHANGED})`,
      CREDITS_CHANGED
    )
  }
}
