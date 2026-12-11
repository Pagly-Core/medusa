import { createStep } from "@medusajs/framework/workflows-sdk"
import { assertCartCurrency } from "../utils/cart-currency"

export interface ValidateCartCurrencyStepInput {
  /**
   * The currency the cart is asked to be in, if any.
   */
  currency_code?: string | null
  /**
   * The cart's region.
   */
  region: { currency_code: string } | null
}

export const validateCartCurrencyStepId = "validate-cart-currency"
/**
 * Pagly: throws unless a cart may be in the currency asked for: its region's,
 * or another one the store supports. Runs before the cart's lines are priced,
 * so a currency the store doesn't sell in is refused as such.
 */
export const validateCartCurrencyStep = createStep(
  validateCartCurrencyStepId,
  async (data: ValidateCartCurrencyStepInput, { container }) => {
    if (data.currency_code && data.region) {
      await assertCartCurrency(
        container,
        data.currency_code,
        data.region.currency_code
      )
    }
  }
)
