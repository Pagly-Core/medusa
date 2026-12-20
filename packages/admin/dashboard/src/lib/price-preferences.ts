import { HttpTypes } from "@medusajs/types"

type Preferences = HttpTypes.AdminPricePreference[] | null | undefined

const sameCurrency = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase()

/**
 * Pagly: a currency's price preference, whatever the case of its code.
 */
export const currencyPricePreference = (
  preferences: Preferences,
  currencyCode: string | null | undefined
) =>
  preferences?.find(
    (p) => p.attribute === "currency_code" && sameCurrency(p.value, currencyCode)
  )

/**
 * Pagly: a region's price preference: its own row, else its currency's. A store owns its currency's
 * row (UYU prices include IVA) and sees no region row, so reading the region row alone said "not tax
 * inclusive" (Pagly-Core/pagly-app#325).
 */
export const regionPricePreference = (
  preferences: Preferences,
  region: { id: string; currency_code?: string | null }
) =>
  preferences?.find(
    (p) => p.attribute === "region_id" && p.value === region.id
  ) ?? currencyPricePreference(preferences, region.currency_code)
