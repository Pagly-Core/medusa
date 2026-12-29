import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
})

import { productPriceLabel } from "../product-list-columns"

const product = (...prices: [number, string][]) =>
  ({
    variants: prices.map(([amount, currency_code], index) => ({
      id: `v${index}`,
      prices: [{ amount, currency_code, rules: {} }],
    })),
  }) as any

const SOLD_IN = [
  { currency_code: "usd", is_default: false },
  { currency_code: "uyu", is_default: true },
]

// Intl puts a no-break space between the code and the amount.
const label = (...prices: [number, string][]) =>
  productPriceLabel(product(...prices), SOLD_IN)?.replace(/\u00a0/g, " ")

describe("the product list's price", () => {
  // An advisory session at US$ 60 read "-", as if it had no price.
  it("names the currency of a product with no price in the store's", () => {
    expect(label([60, "usd"])).toBe("USD 60")
    expect(label([60, "usd"], [90, "usd"])).toBe("USD 60 - USD 90")
  })

  it("reads the store's currency first, and nothing with no price a shopper could pay", () => {
    expect(label([60, "usd"], [2400, "uyu"])).not.toContain("USD")
    expect(productPriceLabel({ variants: [] }, SOLD_IN)).toBeNull()
    expect(label([60, "eur"])).toBeUndefined()
  })

  it("goes from the least to the most a pack costs", () => {
    const prices = { currency_code: "uyu", price: 4400, original: 5500, most: 6800, most_original: 8500 }
    const pack = { ...product([4400, "uyu"]), metadata: { pagly_pack: { prices, available: 2 } } }

    expect(productPriceLabel(pack, SOLD_IN)).toMatch(/4[.,]400 - .*6[.,]800/)
  })
})
