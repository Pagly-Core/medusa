// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import Items from "../page"

const picker = vi.hoisted(() => ({ loading: false }))

const mutation = vi.hoisted(() => () => ({
  mutateAsync: () => Promise.resolve(),
  isPending: false,
}))

vi.mock("@medusajs/dashboard/components", async () =>
  (await import("../../../../../__tests__/fixtures/dashboard")).dashboardMock()
)

vi.mock("../../../../../hooks/api/draft-orders", () => ({
  useDraftOrder: () => ({
    draft_order: { id: "order_draft", currency_code: "uyu" },
    isPending: false,
    isError: false,
  }),
  useDraftOrderAddItems: mutation,
  useDraftOrderConfirmEdit: mutation,
  useDraftOrderRemoveActionItem: mutation,
  useDraftOrderRequestEdit: mutation,
  useDraftOrderUpdateActionItem: mutation,
  useDraftOrderUpdateItem: mutation,
}))

vi.mock("../../../../../hooks/api/orders", async () => {
  const { mugItem, shirtItem } = await import(
    "../../../../../__tests__/fixtures/one-version-items"
  )

  return {
    useOrderPreview: () => ({
      order: {
        id: "order_draft",
        items: [mugItem, shirtItem],
        item_subtotal: 2790,
      },
      isPending: false,
      isError: false,
    }),
  }
})

vi.mock("../../../../../hooks/api/product-variants", () => ({
  useProductVariants: () => ({
    variants: picker.loading ? undefined : [
      {
        id: "variant_llavero",
        title: "Default variant",
        sku: "LLAVERO",
        manage_inventory: false,
        updated_at: "2026-10-20T12:00:00.000Z",
        product: { id: "prod_llavero", title: "Llavero de cuero" },
      },
      {
        id: "variant_buzo",
        title: "L / Gris",
        sku: "BUZO-L-GRIS",
        manage_inventory: false,
        updated_at: "2026-10-20T12:00:00.000Z",
        product: { id: "prod_buzo", title: "Buzo canguro" },
      },
    ],
    count: picker.loading ? undefined : 2,
    isPending: picker.loading,
    isError: false,
  }),
}))

vi.mock("../../../../../hooks/order-edits/use-cancel-order-edit", () => ({
  useCancelOrderEdit: () => ({ onCancel: vi.fn() }),
}))

vi.mock("../../../../../hooks/order-edits/use-initiate-order-edit", () => ({
  useInitiateOrderEdit: () => {},
}))

beforeAll(() => {
  // jsdom has no scrolling; the data table scrolls to the top on render.
  Element.prototype.scroll = () => {}
})

afterEach(() => {
  cleanup()
})

const ui = () => (
  <MemoryRouter>
    <TooltipProvider>
      <Items />
    </TooltipProvider>
  </MemoryRouter>
)

/** Opens the "+" menu and picks "Add items", which lists the catalog's variants. */
const openVariantPicker = () => {
  const plus = screen
    .getAllByRole("button")
    .find((button) => button.getAttribute("aria-haspopup") === "menu")!
  fireEvent.keyDown(plus, { key: "Enter" })
  fireEvent.click(screen.getByRole("menuitem", { name: "Add items" }))
}

const search = () => screen.queryAllByRole("searchbox").at(-1)

/** With the real windows: what has the focus once the picker is open. */
describe("the variant picker's focus", () => {
  it("is in the search, the first time and the next", async () => {
    render(ui())
    for (let time = 0; time < 2; time++) {
      openVariantPicker()
      await screen.findByText("LLAVERO")
      await waitFor(() => expect(document.activeElement).toBe(search()))
      expect(search()!.closest("[role=dialog]")!.textContent).toContain("LLAVERO")
      fireEvent.keyDown(document.activeElement!, { key: "Escape" })
      await waitFor(() => expect(screen.queryByText("LLAVERO")).toBeNull())
    }
  })

  it("goes to the search when the variants arrive after the window", async () => {
    picker.loading = true
    const { rerender } = render(ui())
    openVariantPicker()
    picker.loading = false
    rerender(ui())
    await screen.findByText("LLAVERO")
    await waitFor(() => expect(document.activeElement).toBe(search()))
  })
})
