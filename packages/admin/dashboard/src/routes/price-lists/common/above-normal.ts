import { HttpTypes } from "@medusajs/types"

import {
  currencyPricePreference,
  regionPricePreference,
} from "../../../lib/price-preferences"
import { PriceListUpdateProductsSchema } from "./schemas"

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

/** Each variant's own prices, by its id: never a list's. */
export type NormalPrices = Map<string, OwnPrice[]>

export type PriceTarget = {
  variantId: string
  currencyCode: string
  regionId?: string
  /** The units the price starts at. */
  quantity?: number | string | null
}

export const normalPricesOf = (
  products: HttpTypes.AdminProduct[] = []
): NormalPrices =>
  new Map(
    products.flatMap((product) =>
      (product.variants ?? []).map((variant) => [
        variant.id,
        (variant.prices ?? []) as OwnPrice[],
      ])
    )
  )

/** A number a form keeps, or none for an empty cell and a text it couldn't read. */
const numberOf = (value: unknown) => {
  const number =
    value === "" || value === null || value === undefined ? NaN : Number(value)
  return Number.isNaN(number) ? undefined : number
}

const regionOf = (price: OwnPrice) => price.rules?.region_id

/** Whether a region is charged taxes the same on its own price as on its currency's. */
const taxedAlike = (
  { regionId, currencyCode }: PriceTarget,
  preferences: HttpTypes.AdminPricePreference[]
) => {
  const currency = !!currencyPricePreference(preferences, currencyCode)
    ?.is_tax_inclusive
  const region = !!regionPricePreference(preferences, {
    id: regionId!,
    currency_code: currencyCode,
  })?.is_tax_inclusive

  // A region that includes them says so of its currency's price too.
  return region || !currency
}

/** The normal price of a target, when `amount` is higher than it. */
export const normalBelow = (
  amount: unknown,
  target: PriceTarget,
  prices: NormalPrices,
  preferences: HttpTypes.AdminPricePreference[] = []
): number | undefined => {
  const listed = numberOf(amount)
  if (listed === undefined) {
    return undefined
  }

  const { regionId } = target
  const currency = target.currencyCode.toLowerCase()
  const units = numberOf(target.quantity) ?? 1

  const matching = (prices.get(target.variantId) ?? []).filter(
    (price) =>
      price.currency_code.toLowerCase() === currency &&
      (numberOf(price.min_quantity) ?? 0) <= units &&
      (numberOf(price.max_quantity) ?? Infinity) >= units &&
      // One for some customers only is not the normal price.
      Object.keys(price.rules ?? {}).every((rule) => rule === "region_id") &&
      (!regionOf(price) || regionOf(price) === regionId)
  )
  const regional = matching.filter(regionOf)
  const charged = regional.length ? regional : matching

  if (
    !charged.length ||
    (regionId && !regional.length && !taxedAlike(target, preferences))
  ) {
    return undefined
  }

  const normal = Math.min(...charged.map((price) => Number(price.amount)))
  return listed > normal ? normal : undefined
}

/** How many of a grid's prices, those by quantity too, are higher than the normal one. */
export const countAboveNormal = (
  products: PriceListUpdateProductsSchema | undefined,
  prices: NormalPrices,
  regions: HttpTypes.AdminRegion[],
  preferences: HttpTypes.AdminPricePreference[] = []
): number => {
  const currencyOf = new Map(regions.map((r) => [r.id, r.currency_code]))
  let total = 0

  for (const { variants } of Object.values(products ?? {})) {
    for (const [variantId, variant] of Object.entries(variants ?? {})) {
      const count = (
        columns: (typeof variant)["currency_prices"] | undefined,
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
              normalBelow(cell?.amount, target, prices, preferences) !==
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

      count(variant.currency_prices, byCurrency)
      count(variant.conditional_currency_prices, byCurrency)
      count(variant.region_prices, byRegion)
      count(variant.conditional_region_prices, byRegion)
    }
  }

  return total
}
