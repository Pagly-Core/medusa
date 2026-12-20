import { describe, expect, it, vi } from "vitest"

// Pagly: quantities follow the admin's language (F29-75). With no language
// set the formatter took the machine's, so a decimal-comma machine read
// "98,25" (F-324): the spec pins one.
const locale = vi.hoisted(() => ({ current: "en-US" }))
vi.mock("../money-amount-helpers", () => ({
  getAmountLocale: () => locale.current,
}))

import { formatQuantity } from "../format-quantity"

describe("formatQuantity", () => {
  it("renders whole quantities without decimals", () => {
    expect(formatQuantity(100)).toBe("100")
  })

  it("renders fractional quantities", () => {
    expect(formatQuantity(98.25)).toBe("98.25")
  })

  it("appends the unit of measure when set", () => {
    expect(formatQuantity(98.25, "lb")).toBe("98.25 lb")
    expect(formatQuantity(0.25, "lb")).toBe("0.25 lb")
  })

  it("hides float artifacts from quantity arithmetic", () => {
    // stocked_quantity - reserved_quantity
    expect(formatQuantity(0.3 - 0.1, "lb")).toBe("0.2 lb")
  })

  it("falls back to a placeholder for missing quantities", () => {
    expect(formatQuantity(undefined)).toBe("-")
    expect(formatQuantity(null, "lb")).toBe("-")
    expect(formatQuantity(NaN)).toBe("-")
  })

  it("renders zero rather than the placeholder", () => {
    expect(formatQuantity(0, "lb")).toBe("0 lb")
  })

  it("writes the decimals the way the admin's language does", () => {
    locale.current = "es-UY"
    try {
      expect(formatQuantity(98.25, "lb")).toBe("98,25 lb")
    } finally {
      locale.current = "en-US"
    }
  })
})
