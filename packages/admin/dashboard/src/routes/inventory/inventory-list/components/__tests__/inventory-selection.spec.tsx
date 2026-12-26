// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

const TOTAL = 612
const LOW = ["iitem_3", "iitem_4"]

vi.mock("react-i18next", () => {
  const t = (key: string, values?: { formatted?: string }) => (values?.formatted ? `${key} ${values.formatted}` : key)
  const i18n = { language: "es" }
  return { useTranslation: () => ({ t, i18n }) }
})
vi.mock("../../../../../hooks/api/inventory", () => ({
  useInventoryItems: (query: { limit: number; offset?: number; id?: string[] }) => {
    const ids = query.id ?? Array.from({ length: TOTAL }, (_, index) => `iitem_${index + 1}`)
    const offset = query.offset ?? 0
    return {
      inventory_items: ids.slice(offset, offset + query.limit).map((id) => ({ id, title: id, sku: id })),
      count: ids.length,
      isPending: false,
      isError: false,
    }
  },
}))
vi.mock("../inventory-stats", () => ({
  LOW_STOCK: 5,
  useInventoryStats: () => ({
    units: 0,
    reserved: 0,
    products: 0,
    variants: 0,
    ids: { all: [], stocked: [], low: LOW, out: [] },
    counts: { all: TOTAL, stocked: 600, low: 2, out: 0 },
  }),
}))
vi.mock("../use-inventory-table-filters", () => ({ useInventoryTableFilters: () => [] }))
vi.mock("../inventory-actions", () => ({
  InventoryActions: ({ item, onDeleted }: { item: { id: string }; onDeleted?: () => void }) => (
    <button onClick={onDeleted}>{`borrar ${item.id}`}</button>
  ),
}))

import { LIST_BULK_KEY, ListBulkActionsProps } from "../../../../../lib/list-bulk"
import { readStockEditor } from "../../../inventory-stock/stock-editor-items"
import { InventoryListTable } from "../inventory-list-table"

let latest: ListBulkActionsProps | null = null
let address = ""
let go: (params: Record<string, string>) => void = () => {}
let saved: (from: string) => void = () => {}
let close: () => void = () => {}

const Address = () => {
  const location = useLocation()
  const [, set] = useSearchParams()
  address = `${location.pathname}${location.search}`
  go = (params) => act(() => set(params))
  const navigate = useNavigate()
  saved = (from) => {
    act(() => navigate(from))
    act(() => navigate("/inventory", { state: { isSubmitSuccessful: true } }))
  }
  close = () => act(() => navigate({ pathname: "/inventory", search: location.search }))
  return null
}

const draw = (at = "/inventory") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <TooltipProvider>
        <Address />
        <InventoryListTable />
      </TooltipProvider>
    </MemoryRouter>
  )

const row = (id: string) => screen.getByLabelText(`listSelection.row ${id}`)
const all = () => fireEvent.click(screen.getByText(/listSelection.selectAll/))
const editor = () => screen.queryByText("inventory.stock.action")

Element.prototype.scroll = () => {}

/** Pagly: Inventario can be ticked past its page, for the stock editor and the plugin's bulk action. */
describe("selecting inventory items", () => {
  beforeEach(() => {
    latest = null
    ;(globalThis as Record<string, unknown>)[LIST_BULK_KEY] = {
      Actions: (props: ListBulkActionsProps) => {
        latest = props
        return null
      },
      Progress: () => null,
    }
  })
  afterEach(() => {
    cleanup()
    delete (globalThis as Record<string, unknown>)[LIST_BULK_KEY]
  })

  it("opens the stock editor with every item ticked, on every page", () => {
    draw()
    fireEvent.click(row("iitem_2"))
    go({ offset: "20" })
    fireEvent.click(row("iitem_21"))
    fireEvent.click(editor()!)

    expect(address).toMatch(/^\/stock\?(offset=20&)?s=/)
    expect(readStockEditor(new URLSearchParams(address.split("?")[1]))).toEqual({
      resource: "inventory_item",
      ids: ["iitem_2", "iitem_21"],
    })
  })

  it("puts the bar where the headings are, so the rows stay in place", () => {
    draw()
    const heading = () => screen.getAllByRole("columnheader").at(-1)!.querySelector(".h-0")
    expect(heading()).toBeNull()
    fireEvent.click(row("iitem_2"))
    expect(heading()).toBeTruthy()
  })

  it("unticks the rows the stock editor saved, and keeps them when it was closed", () => {
    draw()
    fireEvent.click(row("iitem_2"))
    go({})
    expect(latest?.count).toBe(1)

    latest = null
    saved("/inventory/stock")
    expect(screen.queryByRole("region")).toBeNull()
  })

  it("keeps them ticked after an item was made or the list exported over it", () => {
    draw()
    fireEvent.click(row("iitem_2"))
    saved("/inventory/create")

    expect(screen.getByRole("region")).toBeTruthy()
  })

  it("keeps every one of a filter when the stock editor over it is closed", () => {
    draw("/inventory?stock=low")
    fireEvent.click(row("iitem_3"))
    all()
    fireEvent.click(editor()!)
    expect(address).toMatch(/^\/stock\?stock=low&s=/)
    close()

    expect(latest?.count).toBe(LOW.length)
    expect(latest?.selection).toMatchObject({ filter: { id: LOW } })
  })

  it("forgets a row deleted from its own menu", () => {
    draw()
    fireEvent.click(row("iitem_2"))
    fireEvent.click(row("iitem_3"))
    fireEvent.click(screen.getByText("borrar iitem_2"))

    expect(latest?.selection).toEqual({ resource: "inventory_item", ids: ["iitem_3"] })
  })

  it("never offers more than its editor takes when there is no plugin to do it", () => {
    delete (globalThis as Record<string, unknown>)[LIST_BULK_KEY]
    draw()
    fireEvent.click(row("iitem_2"))

    expect(screen.queryByText(/listSelection.selectAll/)).toBeNull()
    expect(editor()).toBeTruthy()
  })

  it("keeps its stock editor without a plugin", () => {
    delete (globalThis as Record<string, unknown>)[LIST_BULK_KEY]
    draw()
    fireEvent.click(row("iitem_2"))

    expect(editor()).toBeTruthy()
  })

  it("hands every item to the plugin's action, too many for the editor's grid", () => {
    draw()
    fireEvent.click(row("iitem_1"))
    all()

    expect(latest).toMatchObject({ resource: "inventory_item", count: TOTAL, selection: { filter: {} } })
    expect(editor()).toBeNull()
  })

  it("takes a stock tab as the items it shows", () => {
    draw("/inventory?stock=low")
    fireEvent.click(screen.getByLabelText("listSelection.page"))

    expect(latest?.selection).toEqual({ resource: "inventory_item", ids: LOW })
  })
})
