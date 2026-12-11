import { cartCurrencyAllowed, nextCartCurrency } from "../cart-currency"

describe("cartCurrencyAllowed", () => {
  it("allows the region's currency, whatever the store supports", () => {
    expect(
      cartCurrencyAllowed({
        currency: "UYU",
        regionCurrency: "uyu",
        storeCurrencies: [],
      })
    ).toBe(true)
  })

  it("allows another currency the store supports", () => {
    expect(
      cartCurrencyAllowed({
        currency: "usd",
        regionCurrency: "uyu",
        storeCurrencies: ["UYU", "USD"],
      })
    ).toBe(true)
  })

  it("refuses a currency neither the region nor the store has", () => {
    expect(
      cartCurrencyAllowed({
        currency: "eur",
        regionCurrency: "uyu",
        storeCurrencies: ["uyu", "usd"],
      })
    ).toBe(false)
  })
})

describe("nextCartCurrency", () => {
  it("takes the currency the update asks for", () => {
    expect(
      nextCartCurrency({
        requested: "USD",
        regionCurrency: "uyu",
        cartCurrency: "uyu",
        regionIsNew: false,
      })
    ).toBe("usd")
  })

  it("keeps the cart's currency on an update that doesn't name one", () => {
    expect(
      nextCartCurrency({
        regionCurrency: "uyu",
        cartCurrency: "usd",
        regionIsNew: false,
      })
    ).toBe("usd")
  })

  it("takes the new region's currency when the region changes", () => {
    expect(
      nextCartCurrency({
        regionCurrency: "eur",
        cartCurrency: "usd",
        regionIsNew: true,
      })
    ).toBe("eur")
  })

  it("takes the region's currency for a cart that has none", () => {
    expect(
      nextCartCurrency({
        regionCurrency: "uyu",
        cartCurrency: null,
        regionIsNew: false,
      })
    ).toBe("uyu")
  })
})
