import { BigNumber } from "@medusajs/framework/utils"
import { getShippableItemTotal } from "../shippable-item-total"

describe("getShippableItemTotal", () => {
  it("sums the totals of the lines that require shipping", () => {
    expect(
      getShippableItemTotal([
        { requires_shipping: true, total: 2000 },
        { requires_shipping: true, total: 1500 },
        { requires_shipping: false, total: 3000 },
      ])
    ).toBe(3500)
  })

  it("leaves out lines whose shipping is unset", () => {
    expect(
      getShippableItemTotal([
        { requires_shipping: null, total: 3000 },
        { total: 3000 },
        { requires_shipping: true, total: 100 },
      ])
    ).toBe(100)
  })

  it("is 0 for no lines, or none that ship", () => {
    expect(getShippableItemTotal(undefined)).toBe(0)
    expect(getShippableItemTotal(null)).toBe(0)
    expect(getShippableItemTotal([])).toBe(0)
    expect(getShippableItemTotal([null, undefined])).toBe(0)
    expect(
      getShippableItemTotal([{ requires_shipping: false, total: 6000 }])
    ).toBe(0)
  })

  it("returns a plain number from BigNumber, raw and string totals", () => {
    const total = getShippableItemTotal([
      { requires_shipping: true, total: new BigNumber(1000) },
      { requires_shipping: true, total: { value: "250.5", precision: 20 } },
      { requires_shipping: true, total: "49.5" },
    ])

    // The pricing module only matches a number against gt/gte/lt/lte rules.
    expect(typeof total).toBe("number")
    expect(total).toBe(1300)
  })

  it("adds fractional line totals without float drift", () => {
    // 0.1 + 0.2 is 0.30000000000000004 in plain floats.
    expect(
      getShippableItemTotal([
        { requires_shipping: true, total: 0.1 },
        { requires_shipping: true, total: 0.2 },
      ])
    ).toBe(0.3)
  })
})
