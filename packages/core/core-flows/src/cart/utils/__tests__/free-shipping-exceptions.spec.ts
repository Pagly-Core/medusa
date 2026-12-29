import {
  allowsFreeShipping,
  getFreeShippingExcludedProductIds,
} from "../free-shipping-exceptions"

describe("getFreeShippingExcludedProductIds", () => {
  const storeWith = (metadata: unknown) => ({ id: "store_1", metadata })

  it("reads the products the store's free shipping leaves out", () => {
    expect(
      getFreeShippingExcludedProductIds([
        storeWith({
          free_shipping: {
            amount: 3000,
            currency_code: "uyu",
            except_product_ids: ["prod_sofa", "prod_bed"],
          },
        }),
      ])
    ).toEqual(["prod_sofa", "prod_bed"])
  })

  it("keeps only ids", () => {
    expect(
      getFreeShippingExcludedProductIds([
        storeWith({ free_shipping: { except_product_ids: ["prod_sofa", 7, null, ""] } }),
      ])
    ).toEqual(["prod_sofa"])
  })

  it.each([
    ["no store", []],
    ["no metadata", [storeWith(null)]],
    ["no free shipping", [storeWith({ other: true })]],
    ["free shipping with no exceptions", [storeWith({ free_shipping: { amount: 3000 } })]],
    ["a malformed list", [storeWith({ free_shipping: { except_product_ids: "prod_sofa" } })]],
  ])("leaves nothing out with %s", (_, stores) => {
    expect(getFreeShippingExcludedProductIds(stores as any)).toEqual([])
  })

  // A scope that sees several stores (the platform's) can't tell whose
  // exceptions a cart follows: it leaves nothing out.
  it("leaves nothing out when it reads more than one store", () => {
    const store = storeWith({ free_shipping: { except_product_ids: ["prod_sofa"] } })
    expect(getFreeShippingExcludedProductIds([store, { ...store, id: "store_2" }])).toEqual([])
  })

  it("leaves nothing out when the read is missing", () => {
    expect(getFreeShippingExcludedProductIds(undefined)).toEqual([])
    expect(getFreeShippingExcludedProductIds(null)).toEqual([])
  })
})

describe("allowsFreeShipping", () => {
  const promotion = (code: string, combines_with?: string[], extra = {}) => ({
    code,
    type: "standard",
    is_automatic: false,
    application_method: { target_type: "items" },
    metadata: combines_with ? { combines_with } : null,
    ...extra,
  })
  const cart = (promotions: unknown[], codes: string[]) =>
    ({
      promotions,
      items: [{ adjustments: codes.map((code) => ({ code })) }, null],
    }) as any
  const store = (combines_with?: string[]) => [
    { metadata: { free_shipping: { amount: 3000, currency_code: "uyu", combines_with } } },
  ]

  it("does from the start, with any discount or none", () => {
    expect(allowsFreeShipping(cart([], []), store())).toBe(true)
    expect(allowsFreeShipping(cart([promotion("A")], ["A"]), store())).toBe(true)
    expect(allowsFreeShipping(cart([promotion("A")], ["A"]), [])).toBe(true)
  })

  it("doesn't beside a discount that leaves it out", () => {
    expect(allowsFreeShipping(cart([promotion("A", [])], ["A"]), store())).toBe(false)
  })

  it("doesn't beside one the store's free shipping leaves out", () => {
    const only = store(["automatic"])
    expect(allowsFreeShipping(cart([promotion("A")], ["A"]), only)).toBe(false)
    expect(
      allowsFreeShipping(cart([promotion("A", undefined, { is_automatic: true })], ["A"]), only)
    ).toBe(true)
  })

  it("only looks at discounts the cart has", () => {
    expect(allowsFreeShipping(cart([promotion("A", [])], []), store())).toBe(true)
  })
})
