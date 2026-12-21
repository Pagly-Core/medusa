// @vitest-environment jsdom
// Pagly: Ubicaciones lists the places the store keeps and sends from. Shipping
// itself (zones, prices, carriers, boxes) is the Envíos page, so the list has
// no side cards: no Perfiles de envío or Tipos de opción de envío links
// (PAGLY-CORE-DIVERGENCE.md).
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))
vi.mock("../location-list-table", () => ({
  LocationListTable: () => <div>the table</div>,
}))
vi.mock("../configurable-location-list-table", () => ({
  ConfigurableLocationListTable: () => <div>the table</div>,
}))
vi.mock("../../../../components/layout-composer", () => {
  const LayoutComposer = ({
    sections,
  }: {
    sections: Record<string, unknown>
  }) => (
    <div>
      {Object.entries(sections).map(([name, node]) => (
        <section key={name} data-section={name}>
          {node as never}
        </section>
      ))}
    </div>
  )
  LayoutComposer.Entry = ({ children }: { children: unknown }) => (
    <>{children as never}</>
  )
  return { LayoutComposer }
})

import { LocationList } from "../location-list"

afterEach(() => cleanup())

describe("Ubicaciones", () => {
  it("is the list alone, with no shipping profile or option type links beside it", () => {
    const { container } = render(
      <MemoryRouter>
        <LocationList />
      </MemoryRouter>
    )
    expect(screen.getByText("the table")).toBeTruthy()
    expect(container.querySelector('a[href*="shipping-profiles"]')).toBeNull()
    expect(
      container.querySelector('a[href*="shipping-option-types"]')
    ).toBeNull()
    expect(container.querySelector('[data-section="side"]')).toBeNull()
  })

  it("names the page in its header, with Crear ubicación there", () => {
    const { container } = render(
      <MemoryRouter>
        <LocationList />
      </MemoryRouter>
    )
    const header = container.querySelector("[data-page-header]") as HTMLElement
    expect(header.querySelector("h1")?.textContent).toBe(
      "stockLocations.domain"
    )
    const create = header.querySelector("[data-page-header-actions] a")
    expect(create?.textContent).toBe("stockLocations.list.create")
    expect(create?.getAttribute("href")).toBe("/create")
  })

  it("is called Ubicaciones, and its button says what it makes", () => {
    expect(es.stockLocations.domain).toBe("Ubicaciones")
    expect(en.stockLocations.domain).toBe("Locations")
    expect((es.stockLocations.list as Record<string, string>).create).toBe(
      "Crear ubicación"
    )
    expect((en.stockLocations.list as Record<string, string>).create).toBe(
      "Create location"
    )
  })
})
