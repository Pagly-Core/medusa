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

/** By line id, or by variant id for every line of the variant. */
export type MissingPrices = Record<string, MissingPrice>

/** A line with no price in the cart's currency, and what core prices it by. */
export interface MissingPriceLine {
  id: string
  variant_id: string
  /** Its quantity, the region, the customer and their groups, as the pricing module takes them. */
  context: Record<string, unknown>
}

type PricedItem = {
  id?: string
  variant_id?: string | null
  unit_price?: BigNumberInput | null
  is_custom_price?: boolean | null
  [key: string]: unknown
}

const lineIdOf = (item: PricedItem) =>
  item.id ?? simpleHash(JSON.stringify(item))

/**
 * The lines that got no price. Custom-priced lines and lines without a
 * variant need none.
 */
const unpricedItems = (
  items: PricedItem[],
  calculatedPriceSets: Record<string, unknown>
) =>
  items.filter(
    (item) =>
      item.variant_id &&
      !(item.is_custom_price ?? isDefined(item.unit_price)) &&
      !calculatedPriceSets[lineIdOf(item)] &&
      !calculatedPriceSets[item.variant_id]
  )

/** The variants of the lines that got no price, once each. */
export function missingPriceVariantIds(
  items: PricedItem[],
  calculatedPriceSets: Record<string, unknown>
): string[] {
  return [
    ...new Set(
      unpricedItems(items, calculatedPriceSets).map((item) => item.variant_id!)
    ),
  ]
}

/** The lines that got no price, each with the context it was looked up by. */
export function missingPriceLines(
  items: PricedItem[],
  calculatedPriceSets: Record<string, unknown>,
  priced: {
    id: string
    variantId: string
    context: Record<string, unknown>
  }[]
): MissingPriceLine[] {
  const missing = new Set(
    unpricedItems(items, calculatedPriceSets).map(lineIdOf)
  )

  return priced
    .filter(({ id }) => missing.has(id))
    .map(({ id, variantId, context }) => ({
      id,
      variant_id: variantId,
      context,
    }))
}

/** The price a handler gave a line: its own, or its variant's. */
export function missingPriceOf(
  prices: MissingPrices | undefined,
  lineId: string,
  variantId: string
): MissingPrice | undefined {
  return prices?.[lineId] ?? prices?.[variantId]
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
