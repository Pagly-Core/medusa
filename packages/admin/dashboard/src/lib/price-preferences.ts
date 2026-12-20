import { HttpTypes } from "@medusajs/types"

type Preferences = HttpTypes.AdminPricePreference[] | null | undefined

export const currencyPricePreference = (
  preferences: Preferences,
  currencyCode: string | null | undefined
) =>
  preferences?.find(
    (p) => p.attribute === "currency_code" && p.value === currencyCode
  )

export const regionPricePreference = (
  preferences: Preferences,
  region: { id: string; currency_code?: string | null }
) =>
  preferences?.find(
    (p) => p.attribute === "region_id" && p.value === region.id
  )
