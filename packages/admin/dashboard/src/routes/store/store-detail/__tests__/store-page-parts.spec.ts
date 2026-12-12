import { describe, expect, it } from "vitest"

import { INJECTION_ZONES } from "../../../../../../admin-shared/src/extensions/widgets/constants"
import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"

// Pagly: the places on Settings › Tienda a plugin part goes (Companion App
// Figma 9186:651). Each is a registry: a part names its place, the page never
// names a plugin.
const STORE_PART_ZONES = [
  "store.details.content",
  "store.details.prices",
  "store.details.main",
  "store.edit.general",
]

const NEW_KEYS = [
  "store.page.general.title",
  "store.page.general.description",
  "store.page.general.editLabel",
  "store.page.currencies.description",
  "store.page.currencies.editLabel",
  "store.page.currencies.search",
  "store.page.currencies.tabs.all",
  "store.page.currencies.tabs.taxInclusive",
  "store.page.currencies.tabs.taxExclusive",
]

const read = (catalog: Record<string, any>, key: string) =>
  key.split(".").reduce<any>((node, part) => node?.[part], catalog)

describe("store page parts", () => {
  it("lets plugins place parts in the four store page zones", () => {
    for (const zone of STORE_PART_ZONES) {
      expect(INJECTION_ZONES, zone).toContain(zone)
    }
  })

  it("drops the old before/after zones: the page is a fixed layout now", () => {
    expect(INJECTION_ZONES).not.toContain("store.details.before")
    expect(INJECTION_ZONES).not.toContain("store.details.after")
  })

  it("has every new store page string in English and Spanish", () => {
    for (const key of NEW_KEYS) {
      expect(typeof read(en, key), `en ${key}`).toBe("string")
      expect(typeof read(es, key), `es ${key}`).toBe("string")
    }
  })

  it("says the Figma's words in Spanish", () => {
    expect(read(es, "store.page.general.title")).toBe("Tienda")
    expect(read(es, "store.page.general.description")).toBe(
      "La información general de tu tienda y los valores que se usan por defecto."
    )
    expect(read(es, "store.page.currencies.description")).toBe(
      "Las monedas en las que vendés y si tus precios incluyen impuestos."
    )
    expect(read(es, "store.page.currencies.tabs.all")).toBe("Todas")
    expect(read(es, "store.page.currencies.tabs.taxInclusive")).toBe(
      "Impuestos incluidos"
    )
    expect(read(es, "store.page.currencies.tabs.taxExclusive")).toBe(
      "Impuestos no incluidos"
    )
    expect(read(es, "store.page.currencies.search")).toBe("Buscar moneda")
    expect(read(es, "store.defaultSalesChannel")).toBe(
      "Canal de venta predeterminado"
    )
  })
})
