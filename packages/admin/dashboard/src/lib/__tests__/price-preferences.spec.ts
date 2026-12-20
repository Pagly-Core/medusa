import { HttpTypes } from "@medusajs/types"
import { describe, expect, it } from "vitest"

import {
  currencyPricePreference,
  regionPricePreference,
} from "../price-preferences"

const row = (
  attribute: string,
  value: string,
  is_tax_inclusive: boolean
): HttpTypes.AdminPricePreference =>
  ({ id: `${attribute}-${value}`, attribute, value, is_tax_inclusive }) as any

const uruguay = { id: "reg_uy", currency_code: "uyu" }

// Pagly: a store owns its currency's price preference (UYU includes IVA) and sees no region row, so the
// region screens fell back to "not tax inclusive" (Pagly-Core/pagly-app#325).
describe("regionPricePreference", () => {
  it("uses the region's own row when there is one", () => {
    const prefs = [row("currency_code", "uyu", true), row("region_id", "reg_uy", false)]
    expect(regionPricePreference(prefs, uruguay)?.is_tax_inclusive).toBe(false)
  })

  it("falls back to the region currency's row when no region row is visible", () => {
    const prefs = [row("currency_code", "usd", false), row("currency_code", "uyu", true)]
    expect(regionPricePreference(prefs, uruguay)?.is_tax_inclusive).toBe(true)
  })

  it("matches the currency whatever its case", () => {
    expect(
      regionPricePreference([row("currency_code", "UYU", true)], uruguay)?.is_tax_inclusive
    ).toBe(true)
    expect(
      regionPricePreference([row("currency_code", "uyu", true)], {
        id: "reg_uy",
        currency_code: "UYU",
      })?.is_tax_inclusive
    ).toBe(true)
  })

  it("finds nothing with neither row, or no preferences", () => {
    expect(regionPricePreference([row("region_id", "reg_ar", true)], uruguay)).toBeUndefined()
    expect(regionPricePreference(undefined, uruguay)).toBeUndefined()
  })
})

describe("currencyPricePreference", () => {
  it("matches the currency whatever its case", () => {
    expect(currencyPricePreference([row("currency_code", "UYU", true)], "uyu")?.is_tax_inclusive).toBe(true)
  })

  it("ignores region rows", () => {
    expect(currencyPricePreference([row("region_id", "uyu", true)], "uyu")).toBeUndefined()
  })
})
