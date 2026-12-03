// @vitest-environment jsdom
import i18n from "i18next"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const g = global as any
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
})

import { DISPLAY_STRATEGIES } from "../../table-display-utils"
import { getCellRenderer } from "../cell-renderers"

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

const numberCell = (value: unknown) =>
  getCellRenderer("number").render(value, {}, {} as any, ((k: string) => k) as any)

// Pagly (F29-75): numbers in table cells follow the admin's language, never
// the browser's.
describe("a number in a table cell", () => {
  it("reads as in Uruguay when the admin is in Spanish", async () => {
    await i18n.changeLanguage("es")
    expect(numberCell(1234.5)).toBe("1.234,5")
    expect(DISPLAY_STRATEGIES.number.default(1234.5)).toBe("1.234,5")
  })

  it("reads in English when the admin is in English", async () => {
    await i18n.changeLanguage("en")
    expect(numberCell(1234.5)).toBe("1,234.5")
    expect(DISPLAY_STRATEGIES.number.default(1234.5)).toBe("1,234.5")
  })
})
