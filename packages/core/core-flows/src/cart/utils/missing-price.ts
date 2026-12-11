import { BigNumberInput } from "@medusajs/framework/types"
import { isDefined, simpleHash } from "@medusajs/framework/utils"

/**
 * Pagly: what a `setMissingPrices` handler answers for a variant with no
 * price in the cart's currency, such as its price in another currency
 * converted.
 */
export interface MissingPrice {
  calculated_amount: number
  original_amount?: number
  price_list_type?: string | null
  is_calculated_price_tax_inclusive?: boolean
}

export type MissingPrices = Record<string, MissingPrice>

type PricedItem = {
  id?: string
  variant_id?: string | null
  unit_price?: BigNumberInput | null
  is_custom_price?: boolean | null
  [key: string]: unknown
}

/**
 * The variants of the lines that got no price, once each. Custom-priced
 * lines and lines without a variant need none.
 */
export function missingPriceVariantIds(
  items: PricedItem[],
  calculatedPriceSets: Record<string, unknown>
): string[] {
  const missing = new Set<string>()

  for (const item of items) {
    const isCustomPrice = item.is_custom_price ?? isDefined(item.unit_price)
    if (!item.variant_id || isCustomPrice) {
      continue
    }

    const idLike = item.id ?? simpleHash(JSON.stringify(item))
    if (!calculatedPriceSets[idLike] && !calculatedPriceSets[item.variant_id]) {
      missing.add(item.variant_id)
    }
  }

  return [...missing]
}

/** A handler's price as the calculated price set a line is priced from. */
export function asCalculatedPriceSet(price: MissingPrice) {
  const original = price.original_amount ?? price.calculated_amount
  const listType = price.price_list_type ?? null

  return {
    id: "missing_price",
    is_calculated_price_price_list: !!listType,
    is_calculated_price_tax_inclusive:
      !!price.is_calculated_price_tax_inclusive,
    calculated_amount: price.calculated_amount,
    is_original_price_price_list: false,
    is_original_price_tax_inclusive: !!price.is_calculated_price_tax_inclusive,
    original_amount: original,
    calculated_price: { price_list_type: listType },
    original_price: { price_list_type: null },
  }
}
