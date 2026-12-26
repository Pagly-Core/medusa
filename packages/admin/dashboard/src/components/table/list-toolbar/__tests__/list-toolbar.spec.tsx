// @vitest-environment jsdom
import { createDataTableColumnHelper, TooltipProvider } from "@medusajs/ui"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createInstance } from "i18next"
import { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))

import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"
import { DataTable } from "../../../data-table"
import { DataTableQuery } from "../../data-table/data-table-query"
import { LIST_TOOLBAR_CLASSES } from "../list-toolbar"

/**
 * Pagly: every list has the same search row (user, 2026-12-26, over the
 * blank left side of the lists' toolbars: "Empty space that could be used for
 * a better search bar"). The search box takes all the room; the filter and
 * sort buttons follow it; the filters in use go on a row of their own. The
 * dashboard's two tables draw it, and the plugin's twin
 * (`@pagly/storefront` admin, components/common/list-toolbar.tsx) holds these
 * same classes.
 */
const GOLDEN = {
  root: "flex w-full items-center gap-2 px-6 py-4",
  search: "min-w-0 flex-1",
  chips: "flex flex-wrap items-center gap-2 px-6 py-2",
}

beforeAll(() => {
  // jsdom has no scrolling; the data table scrolls to the top on render.
  Element.prototype.scroll = () => {}
})
afterEach(() => cleanup())

const renderIn = async (ui: ReactNode, url = "/") => {
  const i18n = createInstance()
  await i18n.init({
    lng: "es",
    resources: { en: { translation: en }, es: { translation: es } },
  })
  return render(
    <I18nextProvider i18n={i18n as never}>
      <MemoryRouter initialEntries={[url]}>
        <TooltipProvider>{ui}</TooltipProvider>
      </MemoryRouter>
    </I18nextProvider>
  )
}

const status = {
  key: "status",
  label: "Estado",
  type: "select" as const,
  options: [{ label: "Borrador", value: "draft" }],
}

const follows = (a: Element, b: Element) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

describe("the search row of a list", () => {
  it("keeps the classes the plugin's twin holds too", () => {
    expect(LIST_TOOLBAR_CLASSES).toEqual(GOLDEN)
  })

  describe("on the lists with the older table", () => {
    const query = (
      <DataTableQuery
        search
        filters={[status]}
        orderBy={[{ key: "title" as never, label: "Título" }]}
      />
    )

    it("gives the search box all the room, then filter and sort", async () => {
      await renderIn(query)
      const box = screen.getByRole("searchbox")
      expect(box.closest("[data-list-search]")!.className).toBe(GOLDEN.search)
      const filter = screen.getByRole("button", { name: es.filters.filterLabel })
      const sort = screen.getByRole("button", { name: es.filters.sortLabel })
      expect(follows(box, filter)).toBe(true)
      expect(follows(filter, sort)).toBe(true)
      expect(filter.parentElement).toBe(sort.parentElement)
    })

    it("draws no row for filters nobody chose", async () => {
      const { container } = await renderIn(query)
      expect(container.querySelector("[data-list-chips]")).toBeNull()
    })

    it("puts the filters in use on a row under it, with one way to clear them", async () => {
      const { container } = await renderIn(query, "/?status=draft")
      const chips = container.querySelector("[data-list-chips]")!
      expect(chips.className).toBe(GOLDEN.chips)
      expect(chips.textContent).toContain("Borrador")
      expect(chips.contains(screen.getByRole("searchbox"))).toBe(false)
      fireEvent.click(screen.getByRole("button", { name: es.actions.clearAll }))
      expect(container.querySelector("[data-list-chips]")).toBeNull()
    })

    it("draws nothing for a table with nothing to look for", async () => {
      const { container } = await renderIn(<DataTableQuery />)
      expect(container.textContent).toBe("")
      expect(container.querySelector("div")).toBeNull()
    })
  })

  describe("on the lists with the newer table", () => {
    type Row = { id: string; name: string }
    const helper = createDataTableColumnHelper<Row>()
    const columns = [
      helper.accessor("name", { header: "Nombre", enableSorting: true }),
    ]
    const table = (props: Record<string, unknown> = {}) => (
      <DataTable<Row>
        data={[{ id: "1", name: "Uno" }]}
        rowCount={1}
        columns={columns}
        getRowId={(row) => row.id}
        filters={[{ ...status, id: "status" } as never]}
        emptyState={{ empty: { heading: "Todavía nada" }, filtered: { heading: "Sin resultados" } }}
        {...props}
      />
    )

    it("gives the search box all the room, then filter and sort", async () => {
      await renderIn(table())
      const box = screen.getByRole("searchbox")
      expect(box.closest("[data-list-search]")!.className).toBe(GOLDEN.search)
      const filter = screen.getByRole("button", { name: es.filters.filterLabel })
      const sort = screen.getByRole("button", { name: es.filters.sortLabel })
      expect(follows(box, filter)).toBe(true)
      expect(follows(filter, sort)).toBe(true)
    })

    it("puts a card's name and button on a row over it", async () => {
      await renderIn(
        table({ heading: "Productos", action: { label: "Agregar", to: "add" } })
      )
      const box = screen.getByRole("searchbox")
      const heading = screen.getByRole("heading", { name: "Productos" })
      const add = screen.getByRole("link", { name: "Agregar" })
      expect(follows(heading, add)).toBe(true)
      expect(follows(add, box)).toBe(true)
      expect(
        box.closest("[data-list-toolbar]")!.contains(heading)
      ).toBe(false)
    })

    it("has no search, and no page count, over a list with nothing in it yet", async () => {
      const { container } = await renderIn(table({ data: [], rowCount: 0 }))
      expect(screen.getByText("Todavía nada")).toBeTruthy()
      expect(screen.queryByRole("searchbox")).toBeNull()
      expect(container.textContent).not.toContain(es.general.next)
    })

    it("keeps the search when it is the search that found nothing, and once it is cleared", async () => {
      await renderIn(table({ data: [], rowCount: 0 }), "/?q=zzz")
      expect(screen.getByText("Sin resultados")).toBeTruthy()
      const box = screen.getByRole("searchbox")
      fireEvent.change(box, { target: { value: "" } })
      await waitFor(() => expect(screen.getByText("Todavía nada")).toBeTruthy())
      expect(box.isConnected).toBe(true)
    })

    it.each(["draft", "%22draft%22"])("takes one id in the address (%s) for a list of one, as the filter keeps it", async (id) => {
      const options = [
        { label: "Abierto", value: "open" },
        { label: "Borrador", value: "draft" },
      ]
      await renderIn(
        table({ filters: [{ id: "status", label: "Estado", type: "select", options } as never] }),
        `/?status=${id}`
      )
      const chip = screen.getByText("Borrador")
      fireEvent.click(chip.closest("button") ?? chip)
      // Opening the list of a plain string threw as soon as a choice was changed.
      const open = await screen.findByText("Abierto")
      fireEvent.click(open.closest("button") ?? open)
      await waitFor(() => expect(document.body.textContent).toMatch(/Borrador, Abierto|2/))
    })

    it("has none either when the page says a filter it always sets is the only one", async () => {
      const url = "/?status=%22draft%22"
      await renderIn(table({ data: [], rowCount: 0 }), url)
      expect(screen.getByRole("searchbox")).toBeTruthy()
      cleanup()

      const { container } = await renderIn(table({ data: [], rowCount: 0, blank: true }), url)
      expect(screen.queryByRole("searchbox")).toBeNull()
      expect(container.textContent).not.toContain(es.general.next)
    })

    it("draws one line under a card's name, not two, when no search row follows it", async () => {
      const row = () => screen.getByRole("heading", { name: "Productos" }).parentElement!.parentElement!
      await renderIn(table({ heading: "Productos" }))
      expect(row().className).toContain("border-b")
      cleanup()

      await renderIn(table({ heading: "Productos", data: [], rowCount: 0 }))
      expect(row().className).not.toContain("border-b")
    })
  })
})
