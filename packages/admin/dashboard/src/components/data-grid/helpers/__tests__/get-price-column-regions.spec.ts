import { describe, expect, it } from "vitest"

import {
  getDefaultColumnVisibility,
  getHiddenRegionIds,
  getPriceColumnRegions,
  getRegionIdsWithPrices,
  hasPriceValue,
} from "../get-price-column-regions"

const uruguay = { id: "reg_uy", name: "Uruguay", currency_code: "uyu" }
const argentina = { id: "reg_ar", name: "Argentina", currency_code: "ars" }
const montevideo = { id: "reg_mvd", name: "Montevideo", currency_code: "uyu" }

describe("getPriceColumnRegions", () => {
  it("hides the region column of a one-currency, one-region store", () => {
    expect(
      getPriceColumnRegions({
        currencies: ["uyu"],
        regions: [uruguay],
        regionIdsWithPrices: [],
      })
    ).toEqual([])
  })

  it("shows a region that already has a price, even one equal to the currency price", () => {
    expect(
      getPriceColumnRegions({
        currencies: ["uyu"],
        regions: [uruguay, montevideo],
        regionIdsWithPrices: ["reg_mvd"],
      })
    ).toEqual([montevideo])
  })

  it("shows a region whose currency has no currency column", () => {
    expect(
      getPriceColumnRegions({
        currencies: ["uyu"],
        regions: [uruguay, argentina],
        regionIdsWithPrices: [],
      })
    ).toEqual([argentina])
  })

  it("matches currencies whatever their case", () => {
    expect(
      getPriceColumnRegions({
        currencies: ["UYU"],
        regions: [uruguay],
        regionIdsWithPrices: [],
      })
    ).toEqual([])
  })

  it("keeps the regions' order", () => {
    expect(
      getPriceColumnRegions({
        currencies: [],
        regions: [uruguay, argentina, montevideo],
        regionIdsWithPrices: [],
      })
    ).toEqual([uruguay, argentina, montevideo])
  })
})

describe("hasPriceValue", () => {
  it.each([
    [0, true],
    ["0", true],
    [1500, true],
    ["12.5", true],
    [[{ amount: 10 }], true],
    [[{ amount: "" }, { amount: 3 }], true],
    [{ amount: 0 }, true],
    [undefined, false],
    [null, false],
    ["", false],
    [[], false],
    [[{ amount: "" }], false],
    [{ amount: undefined }, false],
  ])("%j -> %s", (value, expected) => {
    expect(hasPriceValue(value)).toBe(expected)
  })
})

describe("getRegionIdsWithPrices", () => {
  const regions = [uruguay, argentina, montevideo]

  it("reads region keys from a record that mixes currencies and regions", () => {
    expect(
      getRegionIdsWithPrices(
        [{ uyu: 1000, reg_uy: 1000 }, { uyu: 900 }],
        regions
      )
    ).toEqual(["reg_uy"])
  })

  it("counts tiered and price-list rows", () => {
    expect(
      getRegionIdsWithPrices(
        [
          { reg_ar: [{ amount: 50, min_quantity: 2 }] },
          { reg_mvd: [{ amount: "" }] },
        ],
        regions
      )
    ).toEqual(["reg_ar"])
  })

  it("skips empty cells, missing records and unknown regions", () => {
    expect(
      getRegionIdsWithPrices(
        [undefined, null, { reg_uy: "", reg_gone: 10 }],
        regions
      )
    ).toEqual([])
  })

  it("lists each region once", () => {
    expect(
      getRegionIdsWithPrices([{ reg_uy: 1 }, { reg_uy: 2 }], regions)
    ).toEqual(["reg_uy"])
  })
})

describe("getDefaultColumnVisibility", () => {
  it("starts the columns marked hiddenByDefault hidden and leaves the rest alone", () => {
    expect(
      getDefaultColumnVisibility([
        { id: "currency_prices.uyu", meta: {} },
        { id: "region_prices.reg_uy", meta: { hiddenByDefault: true } },
        { id: "title" },
      ] as any)
    ).toEqual({ "region_prices.reg_uy": false })
  })
})

describe("getHiddenRegionIds", () => {
  it("lists the regions whose column starts hidden", () => {
    expect(
      getHiddenRegionIds({
        currencies: ["uyu"],
        regions: [uruguay, argentina, montevideo],
        regionIdsWithPrices: ["reg_mvd"],
      })
    ).toEqual(["reg_uy"])
  })
})
