import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"

export type ItemWithShippingTotal = {
  id?: string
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
 * the cart module computes them. A line that ships without one throws, since
 * counting it as 0 would turn free shipping off without a word.
 */
export const getShippableItemTotal = (
  items: (ItemWithShippingTotal | null | undefined)[] | null | undefined
): number => {
  let total = MathBN.convert(0)

  for (const item of items ?? []) {
    if (!item?.requires_shipping) {
      continue
    }

    if (item.total === undefined || item.total === null) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Line item${
          item.id ? ` ${item.id}` : ""
        } has no total to count toward the shipping price: read the cart with its item_total`
      )
    }

    total = MathBN.add(total, item.total)
  }

  return total.toNumber()
}
