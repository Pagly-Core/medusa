import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

import { bucketOf, inventoryStats } from "../inventory-stats"

const item = (id: string, stocked: number, reserved = 0, product = "prod_1") => ({
  id,
  stocked_quantity: stocked,
  reserved_quantity: reserved,
  variants: [{ id: `variant_${id}`, product_id: product }],
})

describe("inventory figures", () => {
  it("reads 10 units or fewer as low stock and none as out of stock", () => {
    expect(bucketOf(item("a", 11))).toBe("stocked")
    expect(bucketOf(item("a", 10))).toBe("low")
    expect(bucketOf(item("a", 1))).toBe("low")
    expect(bucketOf(item("a", 0))).toBe("out")
    expect(bucketOf(item("a", -2))).toBe("out")
  })

  it("adds units, reserved units, products and variants, and counts low items in Con stock too", () => {
    const stats = inventoryStats([
      item("a", 38, 0, "prod_correa"),
      item("b", 23, 1),
      item("c", 8, 2),
      item("d", 0),
    ])
    expect(stats.units).toBe(69)
    expect(stats.reserved).toBe(3)
    expect(stats.products).toBe(2)
    expect(stats.variants).toBe(4)
    expect(stats.counts).toEqual({ all: 4, stocked: 3, low: 1, out: 1 })
    expect(stats.ids.low).toEqual(["c"])
  })
})
