import { HttpTypes } from "@medusajs/types"

import {
  currencyPricePreference,
  regionPricePreference,
} from "../../../lib/price-preferences"
import {
  PriceListUpdateProductsSchema,
  PriceListUpdateProductVariantsSchema,
} from "./schemas"

/**
 * Pagly: which prices of a list are higher than the product's normal one, as
 * the pricing module picks it. A list that replaces prices may charge a group
 * of customers more, and the merchant hears of it; nothing is blocked.
 */

/** What the price grids ask of a product, so that no cell asks for its own. */
export const NORMAL_PRICE_FIELDS = [
  "variants.prices.amount",
  "variants.prices.currency_code",
  "variants.prices.min_quantity",
  "variants.prices.max_quantity",
  "variants.prices.price_rules.attribute",
  "variants.prices.price_rules.value",
].join(",")

type OwnPrice = {
  amount: number
  currency_code: string
  min_quantity?: number | string | null
  max_quantity?: number | string | null
  rules?: Record<string, unknown> | null
}

type Region = {
  id: string
  currency: string
  /** Whether it is charged taxes the same on its own price as on its currency's. */
  taxedAlike: boolean
}

/** Each variant's own prices, never a list's, and the regions that pay them. */
export type NormalPrices = { own: Map<string, OwnPrice[]>; regions: Region[] }

export type PriceTarget = {
  variantId: string
  currencyCode: string
  regionId?: string
  /** The units the price starts at. */
  quantity?: number | string | null
}

/** What the list has for a variant, as the grid's form keeps it. */
export type ListedPrices = Partial<PriceListUpdateProductVariantsSchema[string]>

export const normalPricesOf = (
  products: HttpTypes.AdminProduct[] = [],
  regions: HttpTypes.AdminRegion[] = [],
  preferences: HttpTypes.AdminPricePreference[] = []
): NormalPrices => ({
  own: new Map(
    products.flatMap((product) =>
      (product.variants ?? []).map((variant) => [
        variant.id,
        (variant.prices ?? []) as OwnPrice[],
      ])
    )
  ),
  regions: regions.map(({ id, currency_code }) => ({
    id,
    currency: currency_code.toLowerCase(),
    // A region that includes them says so of its currency's price too.
    taxedAlike:
      !!regionPricePreference(preferences, { id, currency_code })
        ?.is_tax_inclusive ||
      !currencyPricePreference(preferences, currency_code)?.is_tax_inclusive,
  })),
})

/** A number a form keeps, or none for an empty cell and a text it couldn't read. */
const numberOf = (value: unknown) => {
  const number =
    value === "" || value === null || value === undefined ? NaN : Number(value)
  return Number.isNaN(number) ? undefined : number
}

const regionOf = (price: OwnPrice) => price.rules?.region_id

const isFor = (
  units: number,
  price: { min_quantity?: unknown; max_quantity?: unknown }
) =>
  (numberOf(price.min_quantity) ?? 0) <= units &&
  (numberOf(price.max_quantity) ?? Infinity) >= units

/** Whether the list has a price of a region's own for these units, which it pays instead of the currency's. */
const isListedApart = (
  regionId: string,
  units: number,
  listed?: ListedPrices
) =>
  [
    ...(listed?.region_prices?.[regionId] ?? []),
    ...(listed?.conditional_region_prices?.[regionId] ?? []),
  ].some((cell) => numberOf(cell?.amount) !== undefined && isFor(units, cell))

/**
 * The normal price a list's is higher than: what is paid today by the region
 * it is for, its own price before its currency's, and then the lowest. A
 * currency's price is for all its regions but those the list prices on their
 * own, so there it is the lowest any of them pays.
 */
export const normalBelow = (
  amount: unknown,
  target: PriceTarget,
  { own, regions }: NormalPrices,
  listed?: ListedPrices
): number | undefined => {
  const price = numberOf(amount)
  if (price === undefined) {
    return undefined
  }

  const { regionId } = target
  const currency = target.currencyCode.toLowerCase()
  const units = numberOf(target.quantity) ?? 1

  const matching = (own.get(target.variantId) ?? []).filter(
    (one) =>
      one.currency_code.toLowerCase() === currency &&
      isFor(units, one) &&
      // One for some customers only is not the normal price.
      Object.keys(one.rules ?? {}).every((rule) => rule === "region_id")
  )
  const lowest = (prices: OwnPrice[]) =>
    prices.length
      ? Math.min(...prices.map((one) => Number(one.amount)))
      : undefined
  const forAll = lowest(matching.filter((one) => !regionOf(one)))

  const paidIn = ({ id, taxedAlike }: Region) => {
    const regional = lowest(matching.filter((one) => regionOf(one) === id))
    // The two compared are both the region's, both the currency's, or one of each.
    const isAlike = (regional !== undefined) === !!regionId || taxedAlike
    return isAlike ? regional ?? forAll : undefined
  }

  const selling = regions.filter((region) =>
    regionId ? region.id === regionId : region.currency === currency
  )
  const paid =
    selling.length || regionId
      ? selling
          .filter(
            (region) => regionId || !isListedApart(region.id, units, listed)
          )
          .map(paidIn)
      : [forAll]
  const normal = Math.min(
    ...paid.filter((one): one is number => one !== undefined)
  )

  return price > normal ? normal : undefined
}

/** How many of a grid's prices, those by quantity too, are higher than the normal one. */
export const countAboveNormal = (
  products: PriceListUpdateProductsSchema | undefined,
  normalPrices: NormalPrices
): number => {
  const currencyOf = new Map(
    normalPrices.regions.map(({ id, currency }) => [id, currency])
  )
  let total = 0

  for (const { variants } of Object.values(products ?? {})) {
    for (const [variantId, listed] of Object.entries(variants ?? {})) {
      const count = (
        columns: ListedPrices["currency_prices"],
        targetOf: (
          code: string
        ) => Pick<PriceTarget, "currencyCode" | "regionId">
      ) => {
        for (const [code, cells] of Object.entries(columns ?? {})) {
          for (const cell of cells ?? []) {
            const target = {
              variantId,
              ...targetOf(code),
              quantity: cell?.min_quantity,
            }
            if (
              normalBelow(cell?.amount, target, normalPrices, listed) !==
              undefined
            ) {
              total++
            }
          }
        }
      }
      const byCurrency = (currencyCode: string) => ({ currencyCode })
      const byRegion = (regionId: string) => ({
        regionId,
        currencyCode: currencyOf.get(regionId) ?? "",
      })

      count(listed.currency_prices, byCurrency)
      count(listed.conditional_currency_prices, byCurrency)
      count(listed.region_prices, byRegion)
      count(listed.conditional_region_prices, byRegion)
    }
  }

  return total
}
