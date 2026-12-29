import { HttpTypes } from "@medusajs/types"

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
): NormalPrices => new Map()

/** The normal price of a target, when `amount` is higher than it. */
export const normalBelow = (
  amount: unknown,
  target: PriceTarget,
  prices: NormalPrices,
  preferences: HttpTypes.AdminPricePreference[] = []
): number | undefined => undefined

/** How many of a grid's prices, those by quantity too, are higher than the normal one. */
export const countAboveNormal = (
  products: PriceListUpdateProductsSchema | undefined,
  prices: NormalPrices,
  regions: HttpTypes.AdminRegion[],
  preferences: HttpTypes.AdminPricePreference[] = []
): number => 0
