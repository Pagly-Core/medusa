import i18n from "i18next"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { getLocaleAmount, getStylizedAmount } from "../money-amount-helpers"

// Intl puts a no-break space between "$" and the number.
const plain = (text: string) => text.replace(/[  ]/g, " ")

beforeAll(async () => {
  await i18n.init({
    lng: "en",
    fallbackLng: "en",
    resources: { es: { translation: { x: "x" } }, en: { translation: { x: "x" } } },
  })
})

afterAll(async () => {
  await i18n.changeLanguage("en")
})

// Pagly: rates on a location read in whole pesos when there are no cents.
describe("an amount in its currency", () => {
  it("keeps its cents by default", () => {
    expect(getLocaleAmount(290, "usd")).toMatch(/290[.,]00/)
  })

  it("reads a whole amount without cents when asked", () => {
    expect(getLocaleAmount(290, "usd", { wholeWithoutCents: true })).not.toMatch(/290[.,]00/)
    expect(getLocaleAmount(12.5, "usd", { wholeWithoutCents: true })).toMatch(/12[.,]50/)
  })
})

// Pagly (F29-75): amounts follow the admin's language, never the browser's.
describe("an amount in the admin's language", () => {
  it("reads as in Uruguay when the admin is in Spanish", async () => {
    await i18n.changeLanguage("es")
    expect(plain(getLocaleAmount(24900, "uyu"))).toBe("$ 24.900,00")
    expect(plain(getLocaleAmount(1234, "uyu"))).toBe("$ 1.234,00")
    expect(plain(getStylizedAmount(24900, "uyu"))).toBe("$ 24.900,00 UYU")
  })

  it("reads in English when the admin is in English", async () => {
    await i18n.changeLanguage("en")
    expect(plain(getLocaleAmount(24900, "uyu"))).toBe("$24,900.00")
    expect(plain(getStylizedAmount(24900, "uyu"))).toBe("$ 24,900.00 UYU")
  })

  // A tag Intl can't read ("es_UY") never reaches it: i18next resolves it
  // to Spanish, which reads as in Uruguay.
  it("never breaks on a language tag Intl can't read", async () => {
    await i18n.changeLanguage("es_UY")
    expect(() => getLocaleAmount(24900, "uyu")).not.toThrow()
    expect(plain(getLocaleAmount(24900, "uyu"))).toBe("$ 24.900,00")
  })
})
