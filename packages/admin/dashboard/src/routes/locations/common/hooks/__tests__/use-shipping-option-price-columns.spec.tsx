// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useShippingOptionPriceColumns } from "../use-shipping-option-price-columns"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const uruguay = { id: "reg_uy", name: "Uruguay", currency_code: "uyu" } as any
const argentina = { id: "reg_ar", name: "Argentina", currency_code: "ars" } as any

const priceColumns = (
  props: Partial<Parameters<typeof useShippingOptionPriceColumns>[0]>
) =>
  renderHook(() =>
    useShippingOptionPriceColumns({ name: "Envío", currencies: ["uyu"], ...props })
  )
    .result.current.filter((c) => !(c.meta as any)?.hiddenByDefault)
    .map((c) => c.id)
    .filter((id) => /^(currency|region)_prices\./.test(id ?? ""))

describe("shipping option price columns", () => {
  it("hides a region column the currency column covers", () => {
    expect(priceColumns({ regions: [uruguay] })).toEqual([
      "currency_prices.uyu",
    ])
  })

  it("keeps a region the shipping option already prices", () => {
    expect(
      priceColumns({ regions: [uruguay], regionIdsWithPrices: ["reg_uy"] })
    ).toEqual(["currency_prices.uyu", "region_prices.reg_uy"])
  })

  it("keeps a region whose currency has no column", () => {
    expect(priceColumns({ regions: [uruguay, argentina] })).toEqual([
      "currency_prices.uyu",
      "region_prices.reg_ar",
    ])
  })
})
