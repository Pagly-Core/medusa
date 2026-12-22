// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

let stock = 5

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("../../../../hooks/api/inventory", () => ({ inventoryItemsQueryKeys: { list: (query: unknown) => ["inventory_items", query] } }))
vi.mock("../../../../hooks/api", () => ({
  useInventoryItems: () => ({ isPending: false, inventory_items: [] }),
  useStockLocations: () => ({ isPending: false, stock_locations: [] }),
}))
vi.mock("../../../../lib/client", () => ({
  sdk: { admin: { inventoryItem: { list: async () => ({ inventory_items: [{ id: "iitem_1", stock }], count: 1 }) } } },
}))
vi.mock("../../../../components/modals", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return { RouteFocusModal: Object.assign(Part, { Title: Part, Description: Part }) }
})
// As the real form does: what it opens with is what it compares against.
vi.mock("../components/inventory-stock-form", async () => {
  const { useState } = await import("react")
  return {
    InventoryStockForm: ({ items }: { items: { stock: number }[] }) => {
      const [first] = useState(items[0].stock)
      return <p>{`empieza en ${first}`}</p>
    },
  }
})

import { InventoryStock } from "../inventory-stock"

afterEach(cleanup)

/** Pagly: a bulk change made next to the editor is what it opens with. */
it("opens with the stock there is now, not the one it read the last time", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 90_000 } } })
  const open = () =>
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/inventory/stock?inventory_item_ids=iitem_1"]}>
          <InventoryStock />
        </MemoryRouter>
      </QueryClientProvider>
    )
  open()
  expect(await screen.findByText("empieza en 5")).toBeTruthy()
  cleanup()
  await new Promise((done) => setTimeout(done))

  stock = 50
  open()
  expect(await screen.findByText(/empieza en/)).toHaveProperty("textContent", "empieza en 50")
})
