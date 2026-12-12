// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { flexRender } from "@tanstack/react-table"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeStore } from "../../../../__fixtures__/store"
import { StoreCurrencySection } from "../store-currency-section"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

const ALL = [
  { code: "uyu", name: "Uruguayan Peso" },
  { code: "usd", name: "US Dollar" },
]

/** The codes each currency read asked for. */
const asked = vi.hoisted(() => ({ codes: [] as string[][] }))

/** Every currency tax-inclusive, so "not included" has none. */
const prefs = vi.hoisted(() => ({ allInclusive: false }))

vi.mock("../../../../../../hooks/api/currencies", () => ({
  useCurrencies: (query: { code: string[] }, options?: { enabled?: boolean }) => {
    asked.codes.push(query.code)
    // A disabled read under keepPreviousData still hands back the last rows.
    const currencies =
      options?.enabled === false
        ? ALL
        : ALL.filter((c) => query.code.includes(c.code))
    return { currencies, count: currencies.length, isPending: false }
  },
}))

vi.mock("../../../../../../hooks/api/price-preferences", () => ({
  usePricePreferences: () => ({
    price_preferences: [
      { value: "uyu", is_tax_inclusive: true },
      { value: "usd", is_tax_inclusive: prefs.allInclusive },
    ],
    isPending: false,
  }),
}))

vi.mock("../../../../../../hooks/api/store", () => ({
  useUpdateStore: () => ({ mutateAsync: vi.fn() }),
}))

// The table itself is core's; this draws its tabs and its rows' cells.
vi.mock("../../../../../../components/table/data-table", () => ({
  _DataTable: ({ tabs, table }: any) => (
    <div>
      {tabs}
      {table.getRowModel().rows.map((row: any) => (
        <div key={row.id} data-testid={`currency:${row.id}`}>
          {row.getVisibleCells().map((cell: any) => (
            <div key={cell.id}>
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </div>
          ))}
        </div>
      ))}
    </div>
  ),
}))

afterEach(() => {
  cleanup()
  asked.codes = []
  prefs.allInclusive = false
})

const renderCurrencies = (path = "/settings/store") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <TooltipProvider>
        <StoreCurrencySection store={makeStore()} />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("StoreCurrencySection as the Figma's Monedas card", () => {
  it("heads the card with its title, description and a named pencil to the currencies drawer", () => {
    renderCurrencies()

    expect(screen.getByText("store.currencies")).toBeTruthy()
    expect(screen.getByText("store.page.currencies.description")).toBeTruthy()
    const pencil = screen.getByRole("link", {
      name: "store.page.currencies.editLabel",
    })
    expect(pencil.getAttribute("href")).toMatch(/currencies$/)
  })

  it("counts the store's currencies in three tabs: all, taxes included, taxes not included", () => {
    renderCurrencies()

    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent)
    expect(tabs).toEqual([
      "store.page.currencies.tabs.all2",
      "store.page.currencies.tabs.taxInclusive1",
      "store.page.currencies.tabs.taxExclusive1",
    ])
  })

  it("lists only the tab's currencies", () => {
    renderCurrencies("/settings/store?tax=inclusive")

    expect(asked.codes.at(-1)).toEqual(["uyu"])
    expect(screen.getByTestId("currency:uyu")).toBeTruthy()
    expect(screen.queryByTestId("currency:usd")).toBeNull()
  })

  it("lists nothing in an empty tab, not the last tab's rows", () => {
    prefs.allInclusive = true
    renderCurrencies("/settings/store?tax=exclusive")

    expect(screen.queryByTestId("currency:uyu")).toBeNull()
    expect(screen.queryByTestId("currency:usd")).toBeNull()
  })

  it("switches tabs from the tab bar", () => {
    renderCurrencies()

    fireEvent.click(
      screen.getByRole("tab", { name: /store.page.currencies.tabs.taxExclusive/ })
    )

    expect(asked.codes.at(-1)).toEqual(["usd"])
  })

  it("names each currency first, with its flag, in the admin's language", () => {
    renderCurrencies()

    const row = screen.getByTestId("currency:uyu")
    expect(row.querySelector('[data-flag="UY"]')).toBeTruthy()
    expect(row.textContent).toMatch(/peso uruguayo/i)
    // Name before code, as the frame reads.
    expect(row.textContent!.toLowerCase().indexOf("peso uruguayo")).toBeLessThan(
      row.textContent!.indexOf("UYU")
    )
  })
})
