// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen, within } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeStore } from "../../../../__fixtures__/store"
import { StoreGeneralSection } from "../store-general-section"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

const region = vi.hoisted(() => ({
  current: {
    id: "reg_uy",
    name: "Uruguay",
    countries: [{ iso_2: "uy", display_name: "Uruguay" }],
  } as any,
}))

vi.mock("../../../../../../hooks/api/regions", () => ({
  useRegion: () => ({ region: region.current }),
}))

vi.mock("../../../../../../hooks/api", () => ({
  useSalesChannel: () => ({ sales_channel: { id: "sc_1", name: "Salvajes" } }),
  useStockLocation: () => ({
    stock_location: { id: "sloc_1", name: "Depósito" },
  }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

const parts = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => parts.current[zone] ?? [],
  }),
}))

afterEach(() => {
  cleanup()
  parts.current = {}
  region.current = {
    id: "reg_uy",
    name: "Uruguay",
    countries: [{ iso_2: "uy", display_name: "Uruguay" }],
  }
})

const renderGeneral = (store = makeStore()) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <StoreGeneralSection store={store} />
      </TooltipProvider>
    </MemoryRouter>
  )

/** Every row label and plugin row marker, top to bottom. */
const rows = () =>
  screen
    .getAllByTestId(/^(row|part):/)
    .map((el) => el.dataset.testid!.replace(/^(row|part):/, ""))

describe("StoreGeneralSection as the Figma's Tienda card", () => {
  it("heads the card as its details, with a named pencil to the edit drawer", () => {
    renderGeneral()

    // The page's name and description are the page header's (store-detail.tsx).
    expect(screen.queryByText("store.page.general.title")).toBeNull()
    expect(screen.queryByText("store.page.general.description")).toBeNull()
    expect(
      screen.getByRole("heading", { level: 2, name: "fields.details" })
    ).toBeTruthy()
    const pencil = screen.getByRole("link", {
      name: "store.page.general.editLabel",
    })
    expect(pencil.getAttribute("href")).toMatch(/edit$/)
  })

  it("reads name, region, currency, the content rows, channel, location, then the price rows", () => {
    const Content = () => <div data-testid="part:content" />
    const Prices = () => <div data-testid="part:prices" />
    parts.current = {
      "store.details.content": [Content],
      "store.details.prices": [Prices],
    }

    renderGeneral()

    expect(rows()).toEqual([
      "fields.name",
      "store.defaultRegion",
      "store.defaultCurrency",
      "content",
      "store.defaultSalesChannel",
      "store.defaultLocation",
      "prices",
    ])
  })

  it("gives the plugin rows the store", () => {
    const seen: string[] = []
    const Content = ({ data }: any) => {
      seen.push(data.id)
      return null
    }
    parts.current = { "store.details.content": [Content] }

    renderGeneral()

    expect(seen[0]).toBe("store_1")
  })

  it("shows the store's name", () => {
    renderGeneral()
    const row = screen.getByTestId("row:fields.name")
    expect(within(row).getByText("Salvajes")).toBeTruthy()
  })

  it("shows the default region with its country's flag", () => {
    renderGeneral()
    const row = screen.getByTestId("row:store.defaultRegion")
    expect(within(row).getByText("Uruguay")).toBeTruthy()
    expect(row.querySelector('[data-flag="UY"]')).toBeTruthy()
  })

  it("shows no flag for a region of several countries", () => {
    region.current = {
      id: "reg_latam",
      name: "Latinoamérica",
      countries: [{ iso_2: "uy" }, { iso_2: "ar" }],
    }
    renderGeneral()
    const row = screen.getByTestId("row:store.defaultRegion")
    expect(within(row).getByText("Latinoamérica")).toBeTruthy()
    expect(row.querySelector("[data-flag]")).toBeNull()
  })

  it("shows the default currency with its flag, its code and its name in the admin's language", () => {
    renderGeneral()
    const row = screen.getByTestId("row:store.defaultCurrency")
    expect(row.querySelector('[data-flag="UY"]')).toBeTruthy()
    expect(within(row).getByText("UYU")).toBeTruthy()
    expect(within(row).getByText(/peso uruguayo/i)).toBeTruthy()
  })

  it("links the default sales channel and location as badges", () => {
    renderGeneral()
    const channel = within(
      screen.getByTestId("row:store.defaultSalesChannel")
    ).getByRole("link", { name: "Salvajes" })
    expect(channel.getAttribute("href")).toBe("/settings/sales-channels/sc_1")
    const location = within(
      screen.getByTestId("row:store.defaultLocation")
    ).getByRole("link", { name: "Depósito" })
    expect(location.getAttribute("href")).toBe("/settings/locations/sloc_1")
  })

  it("says - for a default the store doesn't have", () => {
    renderGeneral(
      makeStore({
        default_sales_channel_id: null,
        supported_currencies: [],
      } as never)
    )
    expect(
      within(screen.getByTestId("row:store.defaultCurrency")).getByText("-")
    ).toBeTruthy()
  })
})
