import { HttpTypes } from "@medusajs/types"

type RegionLike = Pick<HttpTypes.AdminRegion, "id" | "currency_code">

/**
 * Whether a grid value holds a price. Plain amounts (0 included), tiered
 * rows (`[{ amount }]`) and price-list rows all count; empty cells do not.
 */
export const hasPriceValue = (_value: unknown): boolean => {
  return false
}

/**
 * The ids of the regions that already have a price in any of the given
 * records. A record maps a currency code or a region id to its value, as the
 * price grids store them (`prices`, `region_prices`,
 * `conditional_region_prices`). Keys that are not one of `regions` are
 * ignored, so currency keys in a mixed record never count.
 */
export const getRegionIdsWithPrices = (
  _records: Array<Record<string, unknown> | null | undefined>,
  _regions: Pick<HttpTypes.AdminRegion, "id">[]
): string[] => {
  return []
}

/**
 * The regions that get their own price column. A store that sells in one
 * currency to one region would otherwise see the same price twice
 * ("Price UYU" and "Price Uruguay"), so a region column shows only when:
 * - the region's currency has no currency column, or
 * - a price for that region already exists (equal to the currency price or
 *   not), so a saved region price is never hidden and never left stale.
 */
export const getPriceColumnRegions = <TRegion extends RegionLike>({
  regions,
}: {
  currencies: string[]
  regions: TRegion[]
  regionIdsWithPrices: string[]
}): TRegion[] => {
  return regions
}
