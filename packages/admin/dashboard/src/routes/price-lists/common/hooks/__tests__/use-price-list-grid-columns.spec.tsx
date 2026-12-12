// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { usePriceListGridColumns } from "../use-price-list-grid-columns"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const uruguay = { id: "reg_uy", name: "Uruguay", currency_code: "uyu" } as any
const argentina = { id: "reg_ar", name: "Argentina", currency_code: "ars" } as any

const priceColumns = (props: Parameters<typeof usePriceListGridColumns>[0]) =>
  renderHook(() => usePriceListGridColumns(props))
    .result.current.filter((c) => !(c.meta as any)?.hiddenByDefault)
    .map((c) => c.id)
    .filter((id) => /^(currency|region)_prices\./.test(id ?? ""))

describe("price list grid price columns", () => {
  const currencies = [{ currency_code: "uyu" }] as any

  it("hides a region column the currency column covers", () => {
    expect(priceColumns({ currencies, regions: [uruguay] })).toEqual([
      "currency_prices.uyu",
    ])
  })

  it("keeps a region the price list already prices", () => {
    expect(
      priceColumns({
        currencies,
        regions: [uruguay],
        regionIdsWithPrices: ["reg_uy"],
      })
    ).toEqual(["currency_prices.uyu", "region_prices.reg_uy"])
  })

  it("keeps a region whose currency has no column", () => {
    expect(
      priceColumns({ currencies, regions: [uruguay, argentina] })
    ).toEqual(["currency_prices.uyu", "region_prices.reg_ar"])
  })
})
