// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useSearchParams } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const TOTAL = 45

vi.mock("react-i18next", () => {
  const t = (key: string, values?: { formatted?: string }) => (values?.formatted ? `${key} ${values.formatted}` : key)
  const i18n = { language: "es" }
  return { useTranslation: () => ({ t, i18n }) }
})
vi.mock("../../../../../../hooks/api/products", () => ({
  useProducts: (query: { limit: number; offset?: number; q?: string }) => {
    const offset = query.offset ?? 0
    const count = query.q ? 3 : TOTAL
    return {
      products: Array.from({ length: Math.min(query.limit, count - offset) }, (_, index) => ({
        id: `prod_${query.q ?? ""}${offset + index + 1}`,
        title: `Producto ${offset + index + 1}`,
        status: "published",
      })),
      count,
      isLoading: false,
      isError: false,
    }
  },
}))
vi.mock("../../../../../../hooks/api/store", () => ({ useStore: () => ({ store: undefined }) }))
vi.mock("../../../../../../hooks/table/filters/use-product-table-filters", () => ({ useProductTableFilters: () => [] }))
vi.mock("../product-list-table-actions", () => ({ ProductActions: () => null }))

import { LIST_BULK_KEY, ListBulkActionsProps } from "../../../../../../lib/list-bulk"
import { ProductListTable } from "../product-list-table"

let latest: ListBulkActionsProps | null = null
let go: (params: Record<string, string>) => void = () => {}

const Address = () => {
  const [, set] = useSearchParams()
  go = (params) => act(() => set(params))
  return null
}

const register = () => {
  ;(globalThis as Record<string, unknown>)[LIST_BULK_KEY] = {
    Actions: (props: ListBulkActionsProps) => {
      latest = props
      return <button>Publicar</button>
    },
    Progress: ({ resource }: { resource: string }) => <div data-testid="progress">{resource}</div>,
  }
}

const draw = (address = "/products") =>
  render(
    <MemoryRouter initialEntries={[address]}>
      <Address />
      <ProductListTable />
    </MemoryRouter>
  )

const row = (id: string) => screen.getByRole("checkbox", { name: new RegExp(`listSelection.row ${id}$`) })
const all = () => fireEvent.click(screen.getByRole("button", { name: /listSelection.selectAll/ }))

// jsdom has no scrolling; the table goes back to its top on every page.
Element.prototype.scroll = () => {}

/** Pagly: Productos can be ticked, page by page or every one the filters find, for the plugin's bulk actions. */
describe("selecting products", () => {
  beforeEach(() => {
    latest = null
    register()
  })
  afterEach(() => {
    cleanup()
    delete (globalThis as Record<string, unknown>)[LIST_BULK_KEY]
  })

  it("is not offered without a plugin that does something with it", () => {
    delete (globalThis as Record<string, unknown>)[LIST_BULK_KEY]
    draw()

    expect(screen.queryAllByRole("checkbox")).toHaveLength(0)
    expect(screen.queryByTestId("progress")).toBeNull()
  })

  it("draws the bar once a row is ticked, and how a change goes above the list", () => {
    draw()
    expect(screen.queryByRole("region")).toBeNull()
    expect(screen.getByTestId("progress").textContent).toBe("product")

    fireEvent.click(row("Producto 2"))

    expect(screen.getByRole("region")).toBeTruthy()
    expect(latest).toMatchObject({ resource: "product", count: 1, selection: { resource: "product", ids: ["prod_2"] } })
  })

  it("keeps the ticked rows while paging and sorting, and through a filter", () => {
    draw()
    fireEvent.click(row("Producto 2"))
    go({ offset: "20" })
    fireEvent.click(row("Producto 21"))
    expect(latest?.selection).toEqual({ resource: "product", ids: ["prod_2", "prod_21"] })

    go({ order: "-title" })
    expect(latest?.count).toBe(2)
    go({ q: "luz" })
    expect(latest?.count).toBe(2)
  })

  it("takes every product the filters find, on every page, but the ones unticked", () => {
    draw("/products?status=published")
    // The heading's checkbox takes the page; the bar then offers the rest.
    fireEvent.click(screen.getAllByRole("checkbox")[0])
    expect(latest?.count).toBe(20)
    all()
    expect(latest).toMatchObject({ count: TOTAL, selection: { resource: "product", filter: { status: ["published"] } } })

    go({ status: "published", offset: "20" })
    fireEvent.click(row("Producto 21"))
    expect(latest).toMatchObject({
      count: TOTAL - 1,
      selection: { resource: "product", filter: { status: ["published"] }, except: ["prod_21"] },
    })
  })

  it("lets go of every product when the filters change: the count approved was another one", () => {
    draw()
    fireEvent.click(row("Producto 1"))
    all()
    go({ q: "luz" })

    expect(screen.queryByRole("region")).toBeNull()
  })

  it("lets go of everything from the bar and from the plugin's action", () => {
    draw()
    fireEvent.click(row("Producto 1"))
    fireEvent.click(screen.getByRole("button", { name: "listSelection.clear" }))
    expect(screen.queryByRole("region")).toBeNull()

    fireEvent.click(row("Producto 1"))
    act(() => latest?.clear())
    expect(screen.queryByRole("region")).toBeNull()
  })
})
