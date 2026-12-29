import { MathBN } from "@medusajs/framework/utils"
import { missingPricesResult } from "../schemas"
import {
  asCalculatedPriceSet,
  missingPriceLines,
  missingPriceOf,
  missingPriceVariantIds,
} from "../missing-price"

const amount = (value: unknown) => MathBN.convert(value as any).toNumber()

describe("missingPriceVariantIds", () => {
  it("names each variant whose line got no price, once", () => {
    expect(
      missingPriceVariantIds(
        [
          { id: "item_1", variant_id: "variant_a" },
          { id: "item_2", variant_id: "variant_b" },
          { id: "item_3", variant_id: "variant_b" },
        ],
        { item_1: { calculated_amount: 10 } }
      )
    ).toEqual(["variant_b"])
  })

  it("counts a price found by variant id", () => {
    expect(
      missingPriceVariantIds([{ variant_id: "variant_a", quantity: 1 }], {
        variant_a: { calculated_amount: 10 },
      })
    ).toEqual([])
  })

  it("leaves out custom-priced lines and lines without a variant", () => {
    expect(
      missingPriceVariantIds(
        [
          { id: "item_1", variant_id: "variant_a", unit_price: 5 },
          { id: "item_2", variant_id: "variant_b", is_custom_price: true },
          { id: "item_3", title: "Gift wrap" },
        ],
        {}
      )
    ).toEqual([])
  })
})

describe("missingPriceLines", () => {
  const priced = (id: string, variantId: string, quantity: number) => ({
    id,
    variantId,
    context: { currency_code: "usd", quantity },
  })

  it("names each line that got no price, with what it's priced by", () => {
    expect(
      missingPriceLines(
        [
          { id: "item_1", variant_id: "variant_a" },
          { id: "item_2", variant_id: "variant_b" },
          { id: "item_3", variant_id: "variant_b" },
          { id: "item_4", variant_id: "variant_c", unit_price: 5 },
        ],
        { item_1: { calculated_amount: 10 } },
        [
          priced("item_1", "variant_a", 1),
          priced("item_2", "variant_b", 1),
          priced("item_3", "variant_b", 3),
          priced("item_4", "variant_c", 1),
        ]
      )
    ).toEqual([
      {
        id: "item_2",
        variant_id: "variant_b",
        context: { currency_code: "usd", quantity: 1 },
      },
      {
        id: "item_3",
        variant_id: "variant_b",
        context: { currency_code: "usd", quantity: 3 },
      },
    ])
  })
})

describe("missingPriceOf", () => {
  const prices = {
    item_1: { calculated_amount: 10 },
    variant_a: { calculated_amount: 20 },
  }

  it("is the line's own before its variant's", () => {
    expect(missingPriceOf(prices, "item_1", "variant_a")).toEqual(
      prices.item_1
    )
    expect(missingPriceOf(prices, "item_2", "variant_a")).toEqual(
      prices.variant_a
    )
    expect(missingPriceOf(prices, "item_2", "variant_b")).toBeUndefined()
    expect(missingPriceOf(undefined, "item_1", "variant_a")).toBeUndefined()
  })
})

describe("asCalculatedPriceSet", () => {
  it("is a calculated price set a line can be priced from", () => {
    const set = asCalculatedPriceSet({ calculated_amount: 796.6 })

    expect(amount(set.calculated_amount)).toEqual(796.6)
    expect(amount(set.original_amount)).toEqual(796.6)
    expect(set.is_calculated_price_tax_inclusive).toBe(false)
    expect(set.calculated_price.price_list_type).toBeNull()
  })

  it("keeps a sale's original amount and its tax inclusivity", () => {
    const set = asCalculatedPriceSet({
      calculated_amount: 80,
      original_amount: 100,
      price_list_type: "sale",
      is_calculated_price_tax_inclusive: true,
    })

    expect(amount(set.original_amount)).toEqual(100)
    expect(set.calculated_price.price_list_type).toEqual("sale")
    expect(set.is_calculated_price_tax_inclusive).toBe(true)
  })
})

describe("missingPricesResult", () => {
  it("takes non-negative amounts by variant id", () => {
    expect(
      missingPricesResult.safeParse({ variant_a: { calculated_amount: 10 } })
        .success
    ).toBe(true)
    expect(missingPricesResult.safeParse(undefined).success).toBe(true)
  })

  it("refuses a negative or missing amount", () => {
    expect(
      missingPricesResult.safeParse({ variant_a: { calculated_amount: -1 } })
        .success
    ).toBe(false)
    expect(missingPricesResult.safeParse({ variant_a: {} }).success).toBe(false)
  })
})
