import { BigNumberInput } from "@medusajs/framework/types"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { isShippableLine, ShippableItem } from "./filter-items-by-shipping-profile"

export type ItemWithShippingTotal = ShippableItem & {
  id?: string
  product_id?: string | null
  variant?: { product?: { id?: string | null } | null } | null
  total?: BigNumberInput | null
}

/**
 * Returns the items total of the lines that ship (`isShippableLine`: they
 * require shipping and have a shipping profile, the rule the cart's shipping
 * options are chosen by) and whose profile the store delivers
 * (`deliveryProfileIds`, from `getDeliveryShippingProfileIds`): the sum of
 * their `total` (after discounts, taxes included as the cart's `item_total`
 * counts them), as a plain number. A line of a profile offered only for
 * pickup (a workshop seat) isn't sent, so it counts for nothing (Albura
 * checkout sweep C-06), though it still picks its pickup options.
 *
 * Shipping option prices are matched with it as `item_total`, so a
 * "free over an amount" rule (`item_total gte X`) and a carrier's free-over
 * threshold count only what ships. A gift card or any other line that
 * doesn't ship adds nothing. Every line that ships counts, whatever its
 * profile (the user's decision, 2026-11-30): pass only one profile's lines
 * to count that profile alone. A product the store's free shipping leaves
 * out (`excludedProductIds`, from `getFreeShippingExcludedProductIds`)
 * counts for nothing either (the merchant's pick, 2026-12-13).
 *
 * The pricing module only compares a number against a rule's `gt`, `gte`,
 * `lt` and `lte`, so this never returns a BigNumber. The lines must come
 * with their totals and products' shipping profiles: read the cart with
 * `item_total` (or another total) so the cart module computes them. A line
 * that ships without its total throws, since counting it as 0 would turn
 * free shipping off without a word.
 */
export const getShippableItemTotal = (
  items: (ItemWithShippingTotal | null | undefined)[] | null | undefined,
  deliveryProfileIds: readonly string[],
  excludedProductIds: readonly string[] = []
): number => {
  const delivered = new Set(deliveryProfileIds)
  const excluded = new Set(excludedProductIds)
  let total = MathBN.convert(0)

  for (const item of items ?? []) {
    if (
      !isShippableLine(item) ||
      !delivered.has(item!.variant!.product!.shipping_profile!.id!)
    ) {
      continue
    }

    const productId = item!.product_id ?? item!.variant?.product?.id
    if (productId && excluded.has(productId)) {
      continue
    }

    if (item!.total === undefined || item!.total === null) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Line item${
          item!.id ? ` ${item!.id}` : ""
        } has no total to count toward the shipping price: read the cart with its item_total`
      )
    }

    total = MathBN.add(total, item!.total)
  }

  return total.toNumber()
}
