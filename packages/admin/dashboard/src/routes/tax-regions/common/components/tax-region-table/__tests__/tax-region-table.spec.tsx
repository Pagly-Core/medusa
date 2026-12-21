// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { createInstance } from "i18next"
import { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

import en from "../../../../../../i18n/translations/en.json"
import es from "../../../../../../i18n/translations/es.json"
import { TaxRegionTable } from "../tax-region-table"

/**
 * Pagly: the tax regions list offers Create in its page header, so with no
 * regions its card has nothing to put in the toolbar (no sort, no button) and
 * must not draw an empty strip over the empty state.
 */

const table = (rows: unknown[] = []) =>
  ({
    getState: () => ({ pagination: { pageIndex: 0, pageSize: 20 } }),
    getRowModel: () => ({ rows }),
    getCanNextPage: () => false,
    getCanPreviousPage: () => false,
    getPageCount: () => 1,
    nextPage: () => {},
    previousPage: () => {},
  }) as never

const renderIn = async (ui: ReactNode) => {
  const i18n = createInstance()
  await i18n.init({ lng: "es", resources: { en: { translation: en }, es: { translation: es } } })
  return render(
    <I18nextProvider i18n={i18n as never}>
      <MemoryRouter>{ui}</MemoryRouter>
    </I18nextProvider>
  )
}

afterEach(() => cleanup())

describe("TaxRegionTable", () => {
  it("draws no empty toolbar over a list with no regions", async () => {
    const { container } = await renderIn(
      <TaxRegionTable
        isPending={false}
        queryObject={{}}
        count={0}
        table={table()}
        noRecords={{ kind: "taxRegions" }}
      />
    )
    const root = container.firstElementChild!
    const blank = [...root.children].filter(
      (child) => child.textContent?.trim() === "" && !child.querySelector("button, a, svg, img")
    )
    expect(blank).toEqual([])
    // No toolbar, so none of its controls (the sort trigger has no name: look for any button).
    expect(within(root as HTMLElement).queryAllByRole("button")).toEqual([])
  })

  it("keeps the toolbar when it has a button to show", async () => {
    await renderIn(
      <TaxRegionTable
        isPending={false}
        queryObject={{}}
        count={0}
        table={table()}
        action={{ label: "Crear", to: "create" }}
      />
    )
    expect(screen.getAllByRole("link", { name: "Crear" }).length).toBeGreaterThan(0)
  })

  it("keeps what a detail section puts in the toolbar", async () => {
    await renderIn(
      <TaxRegionTable isPending={false} queryObject={{}} count={0} table={table()}>
        <h2>Provincias</h2>
      </TaxRegionTable>
    )
    expect(screen.getByRole("heading", { name: "Provincias" })).toBeTruthy()
  })
})
