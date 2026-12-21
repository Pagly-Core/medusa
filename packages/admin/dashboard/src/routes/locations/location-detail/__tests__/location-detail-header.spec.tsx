// @vitest-environment jsdom
// Pagly: a location's name, address and menu are its page header, not a card's
// title row (one page header across the admin).
import { cleanup, render } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useLoaderData: () => undefined,
  useParams: () => ({ location_id: "sloc_1" }),
}))
vi.mock("../../../../hooks/api/stock-locations", () => ({
  useStockLocation: () => ({
    stock_location: {
      id: "sloc_1",
      name: "Depósito",
      address: {
        address_1: "Cerro Largo 1062",
        city: "Montevideo",
        country_code: "uy",
      },
    },
    isPending: false,
    isError: false,
  }),
}))
vi.mock("../components/location-header-menu", () => ({
  LocationHeaderMenu: () => <button data-testid="location-menu" />,
}))
vi.mock("../components/location-general-section", () => ({
  LocationGeneralSection: () => <div data-testid="shipping-row" />,
}))
vi.mock("../../../../components/layout-composer", () => {
  const LayoutComposer = ({ sections }: { sections: { main: unknown } }) => (
    <div data-testid="composer">{sections.main as never}</div>
  )
  LayoutComposer.Entry = ({ children }: { children: unknown }) => (
    <>{children as never}</>
  )
  return { LayoutComposer }
})

import { LocationDetail } from "../location-detail"

afterEach(() => cleanup())

describe("a location's page header", () => {
  it("names the location, gives its address and holds its menu, before the cards", () => {
    const { container, getByTestId } = render(
      <MemoryRouter>
        <LocationDetail />
      </MemoryRouter>
    )
    const header = container.querySelector("[data-page-header]") as HTMLElement

    expect(header.querySelector("h1")?.textContent).toBe("Depósito")
    expect(
      header.querySelector("[data-page-header-subtitle]")?.textContent
    ).toContain("Cerro Largo 1062")
    expect(
      header.querySelector(
        "[data-page-header-actions] [data-testid=location-menu]"
      )
    ).toBeTruthy()
    expect(
      header.compareDocumentPosition(getByTestId("composer")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })
})
