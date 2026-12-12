import { HttpTypes } from "@medusajs/types"
import { useMemo } from "react"

type RegionLike = Pick<HttpTypes.AdminRegion, "id" | "currency_code">

/**
 * Whether a grid value holds a price. Plain amounts (0 included), tiered
 * rows (`[{ amount }]`) and price-list rows all count; empty cells do not.
 */
export const hasPriceValue = (value: unknown): boolean => {
  if (value === undefined || value === null || value === "") {
    return false
  }

  if (Array.isArray(value)) {
    return value.some(hasPriceValue)
  }

  if (typeof value === "object") {
    return hasPriceValue((value as { amount?: unknown }).amount)
  }

  return true
}

/**
 * The ids of the regions that already have a price in any of the given
 * records. A record maps a currency code or a region id to its value, as the
 * price grids store them (`prices`, `region_prices`,
 * `conditional_region_prices`). Keys that are not one of `regions` are
 * ignored, so currency keys in a mixed record never count.
 */
export const getRegionIdsWithPrices = (
  records: Array<Record<string, unknown> | null | undefined>,
  regions: Pick<HttpTypes.AdminRegion, "id">[]
): string[] => {
  const regionIds = new Set(regions.map((region) => region.id))
  const found = new Set<string>()

  for (const record of records) {
    for (const [key, value] of Object.entries(record ?? {})) {
      if (regionIds.has(key) && hasPriceValue(value)) {
        found.add(key)
      }
    }
  }

  return [...found]
}

/**
 * The regions whose price column shows when the grid opens. A store that
 * sells in one currency to one region would otherwise see the same price
 * twice ("Price UYU" and "Price Uruguay"), so a region column shows only when:
 * - the region's currency has no currency column, or
 * - a price for that region already exists (equal to the currency price or
 *   not), so a saved region price is never hidden and never left stale.
 */
export const getPriceColumnRegions = <TRegion extends RegionLike>({
  currencies,
  regions,
  regionIdsWithPrices,
}: {
  currencies: string[]
  regions: TRegion[]
  regionIdsWithPrices: string[]
}): TRegion[] => {
  const covered = new Set(currencies.map((code) => code.toLowerCase()))
  const priced = new Set(regionIdsWithPrices)

  return regions.filter(
    (region) =>
      !covered.has(region.currency_code?.toLowerCase()) || priced.has(region.id)
  )
}

/**
 * The regions whose price column starts hidden: the ones the currency column
 * already covers and that have no price yet (see `getPriceColumnRegions`).
 * The columns stay in the grid, so a store that does want a price per region
 * shows them from the View menu.
 */
export const getHiddenRegionIds = ({
  currencies,
  regions,
  regionIdsWithPrices,
}: {
  currencies: string[]
  regions: RegionLike[]
  regionIdsWithPrices: string[]
}): string[] => {
  const shown = new Set(
    getPriceColumnRegions({ currencies, regions, regionIdsWithPrices }).map(
      (region) => region.id
    )
  )

  return regions
    .filter((region) => !shown.has(region.id))
    .map((region) => region.id)
}

/**
 * The grid's first column visibility: columns marked `hiddenByDefault` start
 * hidden; the View menu can show them.
 */
export const getDefaultColumnVisibility = (
  columns: { id?: string; meta?: unknown }[]
): Record<string, boolean> => {
  const visibility: Record<string, boolean> = {}

  for (const column of columns) {
    const meta = column.meta as { hiddenByDefault?: boolean } | undefined
    if (column.id && meta?.hiddenByDefault) {
      visibility[column.id] = false
    }
  }

  return visibility
}

/**
 * `getHiddenRegionIds` for a grid's column hook. The result keeps its
 * identity while the currencies, regions and priced regions stay the same,
 * so the grid's memoised columns are not rebuilt on every render (rebuilding
 * them makes the cell being edited lose focus).
 *
 * Pass the region ids priced in the record as it was loaded (the form's
 * default values), not live form values, so a column never hides itself in
 * the middle of an edit.
 */
export const useHiddenRegionIds = ({
  currencies,
  regions,
  regionIdsWithPrices = [],
}: {
  currencies: string[]
  regions: RegionLike[]
  regionIdsWithPrices?: string[]
}): string[] => {
  const currencyKey = currencies.join(",")
  const pricedKey = [...regionIdsWithPrices].sort().join(",")

  return useMemo(
    () =>
      getHiddenRegionIds({
        currencies: currencyKey ? currencyKey.split(",") : [],
        regions,
        regionIdsWithPrices: pricedKey ? pricedKey.split(",") : [],
      }),
    [currencyKey, pricedKey, regions]
  )
}
