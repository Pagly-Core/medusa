import i18n from "i18next"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { formatCurrency } from "../format-currency"
import { formatQuantity } from "../format-quantity"
import { formatPercentage } from "../percentage-helpers"

// Intl puts a no-break space between "$" and the number.
const plain = (text: string) => text.replace(/[  ]/g, " ")

beforeAll(async () => {
  await i18n.init({ lng: "en", resources: {} })
})

afterAll(async () => {
  await i18n.changeLanguage("en")
})

// Pagly (F29-75): percentages, quantities and money follow the admin's
// language, as amounts do, never the browser's.
describe("numbers in the admin's language", () => {
  it("read as in Uruguay when the admin is in Spanish", async () => {
    await i18n.changeLanguage("es")
    expect(formatPercentage(22)).toBe("22,00%")
    expect(formatQuantity(1234.25, "kg")).toBe("1.234,25 kg")
    expect(plain(formatCurrency(24900, "uyu"))).toBe("$ 24.900,00")
  })

  it("read in English when the admin is in English", async () => {
    await i18n.changeLanguage("en")
    expect(formatPercentage(22)).toBe("22.00%")
    expect(formatQuantity(1234.25, "kg")).toBe("1,234.25 kg")
    expect(plain(formatCurrency(24900, "uyu"))).toBe("UYU 24,900.00")
  })
})
