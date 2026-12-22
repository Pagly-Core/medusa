// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createInstance } from "i18next"
import { I18nextProvider, initReactI18next } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"
import { SelectionBar, SelectionBarProps } from "../selection-bar"

const draw = (props: Partial<SelectionBarProps> = {}, language = "es") => {
  const i18n = createInstance()
  i18n.use(initReactI18next).init({
    lng: language,
    resources: { es: { translation: es }, en: { translation: en } },
    interpolation: { escapeValue: false },
  })
  const handlers = { onTogglePage: vi.fn(), onSelectAll: vi.fn(), onClear: vi.fn() }
  render(
    <I18nextProvider i18n={i18n as never}>
      <SelectionBar resource="product" count={8} total={1248} all={false} page={true} {...handlers} {...props}>
        <button>Publicar</button>
      </SelectionBar>
    </I18nextProvider>
  )
  return handlers
}

/** Pagly: the bar over a list with rows ticked (Productos and Inventario). */
describe("the selection bar", () => {
  afterEach(cleanup)

  it("says how many are ticked and offers every one the filter finds", () => {
    const { onSelectAll } = draw()

    expect(screen.getByRole("region", { name: "Selección" })).toBeTruthy()
    expect(screen.getByText("8 seleccionados")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Seleccionar los 1.248 productos" }))
    expect(onSelectAll).toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Publicar" })).toBeTruthy()
  })

  it("says one alone in the singular", () => {
    draw({ count: 1, page: "indeterminate" })

    expect(screen.getByText("1 seleccionado")).toBeTruthy()
    expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("mixed")
  })

  it("says it takes them all, and lets go of them", () => {
    const { onClear } = draw({ count: 1248, all: true })

    expect(screen.getByText("Los 1.248 seleccionados")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Seleccionar los/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Quitar selección" }))
    expect(onClear).toHaveBeenCalled()
  })

  it("offers every one again after a row of all of them was unticked", () => {
    draw({ count: 1247, all: true, page: "indeterminate" })

    expect(screen.getByText("1.247 seleccionados")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Seleccionar los 1.248 productos" })).toBeTruthy()
  })

  it("offers no more when what is ticked is all there is", () => {
    draw({ count: 3, total: 3 })

    expect(screen.queryByRole("button", { name: /Seleccionar los/ })).toBeNull()
    expect(screen.getByRole("button", { name: "Quitar selección" })).toBeTruthy()
  })

  it("speaks of items in Inventario, and in English", () => {
    draw({ resource: "inventory_item" })
    expect(screen.getByRole("button", { name: "Seleccionar los 1.248 artículos" })).toBeTruthy()
    cleanup()

    draw({}, "en")
    expect(screen.getByText("8 selected")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Select all 1,248 products" })).toBeTruthy()
  })
})
