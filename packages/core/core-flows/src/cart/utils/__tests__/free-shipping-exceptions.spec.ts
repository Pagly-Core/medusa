import { getFreeShippingExcludedProductIds } from "../free-shipping-exceptions"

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
