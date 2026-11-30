import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"

export type ItemWithShippingTotal = {
  requires_shipping?: boolean | null
  total?: BigNumberInput | null
}

/**
 * Returns the items total of the lines that require shipping: the sum of
 * their `total` (after discounts, taxes included as the cart's `item_total`
 * counts them), as a plain number.
 *
 * Shipping option prices are matched with it as `item_total`, so a
 * "free over an amount" rule (`item_total gte X`) and a carrier's free-over
 * threshold count only what ships. A gift card or any other line that
 * doesn't ship adds nothing.
 *
 * The pricing module only compares a number against a rule's `gt`, `gte`,
 * `lt` and `lte`, so this never returns a BigNumber. The lines must come
 * with their totals: read the cart with `item_total` (or another total) so
 * the cart module computes them.
 */
export const getShippableItemTotal = (
  items: (ItemWithShippingTotal | null | undefined)[] | null | undefined
): number => {
  let total = MathBN.convert(0)

  for (const item of items ?? []) {
    if (item?.requires_shipping) {
      total = MathBN.add(total, item.total ?? 0)
    }
  }

  return total.toNumber()
}
