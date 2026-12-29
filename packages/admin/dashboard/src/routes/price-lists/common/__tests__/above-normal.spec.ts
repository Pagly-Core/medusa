import { describe, expect, it } from "vitest"

import { countAboveNormal, normalBelow, normalPricesOf } from "../above-normal"

const own = (amount: number, more: Record<string, unknown> = {}) => ({
  amount,
  currency_code: "uyu",
  min_quantity: null,
  max_quantity: null,
  rules: {},
  ...more,
})
const inRegion = (id: string) => ({ rules: { region_id: id } })
const REGIONS = [
  { id: "reg_uy", currency_code: "uyu" },
  { id: "reg_ar", currency_code: "ars" },
] as any
const pricesWith = (
  { regions = REGIONS, preferences = [] as any },
  ...prices: unknown[]
) =>
  normalPricesOf(
    [{ id: "prod", variants: [{ id: "var", prices }] }] as any,
    regions,
    preferences
  )
const pricesOf = (...prices: unknown[]) => pricesWith({}, ...prices)

const uyu = { variantId: "var", currencyCode: "uyu" }
const uruguay = { ...uyu, regionId: "reg_uy" }
const taxes = (attribute: string, value: string, is_tax_inclusive: boolean) =>
  ({ attribute, value, is_tax_inclusive } as any)

describe("the normal price a list's price is higher than", () => {
  it("is the variant's own, and only when the list's is higher", () => {
    const prices = pricesOf(own(2400))

    expect(normalBelow(3000, uyu, prices)).toBe(2400)
    expect(normalBelow("3000", uyu, prices)).toBe(2400)
    expect(normalBelow(2400, uyu, prices)).toBeUndefined()
    expect(normalBelow(1800, uyu, prices)).toBeUndefined()
  })

  it("is none for a cell with no price in it, or one that can't be read", () => {
    const prices = pricesOf(own(0))

    for (const empty of ["", undefined, null, "NaN:1.2.3", "abc"]) {
      expect(normalBelow(empty, uyu, prices)).toBeUndefined()
    }
    expect(normalBelow(10, uyu, prices)).toBe(0)
  })

  it("is of the same variant and currency: nothing is converted", () => {
    const prices = pricesOf(own(50, { currency_code: "usd" }))

    expect(normalBelow(3000, uyu, prices)).toBeUndefined()
    expect(
      normalBelow(3000, { ...uyu, variantId: "other" }, prices)
    ).toBeUndefined()
    expect(normalBelow(60, { ...uyu, currencyCode: "USD" }, prices)).toBe(50)
  })

  it("is the region's before the currency's, dearer or cheaper, as the core charges", () => {
    const dearer = pricesOf(own(2400), own(2600, inRegion("reg_uy")))
    const cheaper = pricesOf(own(2400), own(2000, inRegion("reg_uy")))

    // 2.500 is over the currency's price, and still less than the region pays.
    expect(normalBelow(2500, uruguay, dearer)).toBeUndefined()
    expect(normalBelow(2700, uruguay, dearer)).toBe(2600)
    expect(normalBelow(2200, uruguay, cheaper)).toBe(2000)
  })

  it("is, for a currency's price, what its regions pay today", () => {
    const dearer = pricesOf(own(2400), own(2600, inRegion("reg_uy")))
    const cheaper = pricesOf(own(2400), own(2000, inRegion("reg_uy")))

    // Uruguay goes down from 2.600, and up from 2.000.
    expect(normalBelow(2500, uyu, dearer)).toBeUndefined()
    expect(normalBelow(2700, uyu, dearer)).toBe(2600)
    expect(normalBelow(2200, uyu, cheaper)).toBe(2000)
    expect(normalBelow(1900, uyu, cheaper)).toBeUndefined()
  })

  it("is any of its regions', each with its own price or the currency's", () => {
    const regions = [...REGIONS, { id: "reg_free", currency_code: "UYU" }]
    const prices = (amount: number) =>
      pricesWith({ regions }, own(2400), own(amount, inRegion("reg_uy")))

    // The other region has no price of its own, so it pays the currency's.
    expect(normalBelow(2500, uyu, prices(2600))).toBe(2400)
    expect(normalBelow(2200, uyu, prices(2000))).toBe(2000)
    expect(normalBelow(2300, uyu, prices(2600))).toBeUndefined()
  })

  it("leaves out the regions the list prices on their own, for the same units", () => {
    const cheaper = pricesOf(own(2400), own(2000, inRegion("reg_uy")))
    const priced = { region_prices: { reg_uy: [{ amount: 1900 }] } }
    const from10 = {
      region_prices: { reg_uy: [{ amount: "" }] },
      conditional_region_prices: {
        reg_uy: [{ amount: "1900", min_quantity: "10", max_quantity: 19 }],
      },
    }
    const at = (quantity?: number, listed?: any) =>
      normalBelow(2200, { ...uyu, quantity }, cheaper, listed)

    expect(at(undefined, priced)).toBeUndefined()
    expect(at(10, priced)).toBeUndefined()
    expect(at(undefined, from10)).toBe(2000)
    expect(at(10, from10)).toBeUndefined()
    expect(at(20, from10)).toBe(2000)
  })

  it("is the currency's own where no region sells in it", () => {
    const prices = pricesOf(own(50, { currency_code: "usd" }))

    expect(normalBelow(60, { ...uyu, currencyCode: "usd" }, prices)).toBe(50)
  })

  it("is the currency's in a region with no price of its own", () => {
    const prices = pricesOf(own(2400), own(1000, inRegion("reg_ar")))

    expect(normalBelow(3000, uruguay, prices)).toBe(2400)
  })

  it("is not compared when only one of the two includes taxes", () => {
    const mixed = [
      taxes("currency_code", "uyu", true),
      taxes("region_id", "reg_uy", false),
    ]
    const compared = (
      target: any,
      preferences: any[],
      price: unknown = own(2400)
    ) => normalBelow(3000, target, pricesWith({ preferences }, price))

    expect(compared(uruguay, mixed)).toBeUndefined()
    expect(compared(uyu, mixed)).toBe(2400)
    expect(compared(uruguay, [taxes("currency_code", "UYU", true)])).toBe(2400)
    // A region that includes them says so of the currency's price too.
    expect(
      compared(uruguay, [
        taxes("currency_code", "uyu", false),
        taxes("region_id", "reg_uy", true),
      ])
    ).toBe(2400)
    expect(compared(uruguay, mixed, own(2400, inRegion("reg_uy")))).toBe(2400)
    // The list's price is the currency's, and what the region pays is its own.
    expect(compared(uyu, mixed, own(2400, inRegion("reg_uy")))).toBeUndefined()
  })

  it("is the one for the same units, the lowest of those that count", () => {
    const prices = pricesOf(
      own(2400),
      own(1800, { min_quantity: 10, max_quantity: 19 }),
      own(1500, { min_quantity: "20" })
    )
    const from = (quantity?: string | number | null) =>
      normalBelow(3000, { ...uyu, quantity }, prices)

    expect(from()).toBe(2400)
    expect(from("")).toBe(2400)
    expect(from(9)).toBe(2400)
    expect(from("10")).toBe(1800)
    expect(from(19)).toBe(1800)
    expect(from(20)).toBe(1500)
  })

  it("is never a price for some customers only", () => {
    const prices = pricesOf(
      own(2400),
      own(1000, { rules: { "customer.groups.id": "wholesale" } })
    )

    expect(normalBelow(3000, uyu, prices)).toBe(2400)
  })
})

it("counts every price of the grid that is higher, those by quantity too", () => {
  const prices = pricesOf(own(2400), own(1800, { min_quantity: 10 }))
  const products = {
    prod: {
      variants: {
        var: {
          currency_prices: { uyu: [{ amount: 3000 }], usd: [{ amount: 90 }] },
          region_prices: { reg_uy: [{ amount: "2500" }], reg_ar: [{}] },
          conditional_currency_prices: {
            uyu: [
              { amount: 2000, min_quantity: 10 },
              { amount: 1700, min_quantity: 20 },
            ],
          },
          conditional_region_prices: {
            reg_uy: [{ amount: 1900, min_quantity: "10" }],
          },
        },
      },
    },
  }

  expect(countAboveNormal(products, prices)).toBe(2)
  expect(countAboveNormal(undefined, prices)).toBe(0)

  // With no price of the region's in the list, the currency's are what it pays.
  const { var: listed } = products.prod.variants
  const alone = { ...listed, region_prices: {}, conditional_region_prices: {} }
  expect(countAboveNormal({ prod: { variants: { var: alone } } }, prices)).toBe(
    2
  )
})
