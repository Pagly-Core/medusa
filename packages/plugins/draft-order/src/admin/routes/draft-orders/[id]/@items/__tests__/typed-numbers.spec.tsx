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
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { mugItem } from "../../../../../__tests__/fixtures/one-version-items"
import Items from "../page"

const mutation = vi.hoisted(() => () => ({
  mutateAsync: () => Promise.resolve(),
  isPending: false,
}))
const update = vi.hoisted(() => vi.fn((_item: unknown) => Promise.resolve()))

vi.mock("@medusajs/dashboard/components", async () =>
  (await import("../../../../../__tests__/fixtures/dashboard")).dashboardMock()
)

vi.mock("../../../../../components/modals", async () =>
  (await import("../../../../../__tests__/fixtures/modals")).modalsMock()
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
  useDraftOrderUpdateItem: () => ({ mutateAsync: update, isPending: false }),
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
    variants: [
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
    count: 2,
    isPending: false,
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

beforeEach(() => {
  update.mockClear()
})

afterEach(() => {
  cleanup()
})

const renderItems = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <Items />
      </TooltipProvider>
    </MemoryRouter>
  )

/** Opens the first line to be edited: its quantity, its price and its button. */
const editFirstLine = () => {
  renderItems()
  const line = screen.getByText(mugItem.product_title).closest("form")!
  fireEvent.click([...line.querySelectorAll("button")].at(-1)!)
  const [quantity, price] = line.querySelectorAll("input")
  const save = () => fireEvent.click([...line.querySelectorAll("button")].at(-1)!)
  return { line, quantity, price, save }
}

const type = (input: HTMLInputElement, text: string) => {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
}

/** Long enough for whatever a press sets off. */
const settle = () => waitFor(() => new Promise((done) => setTimeout(done, 30)))

describe("a draft's price and quantity", () => {
  it.each([
    ["1.000", 1000],
    ["1,000", 1000],
    ["12.34", 12.34],
    ["12,34", 12.34],
    ["0", 0],
  ])("a price of %s is %s", async (text, amount) => {
    const { price, save } = editFirstLine()
    type(price, text)
    save()

    await waitFor(() =>
      expect(update.mock.lastCall?.[0]).toMatchObject({ unit_price: amount })
    )
  })

  it.each(["", "1,2,3"])("a price of \"%s\" isn't saved", async (text) => {
    const { line, price, save } = editFirstLine()
    type(price, text)
    save()
    await settle()

    expect(update).not.toHaveBeenCalled()
    expect(line.querySelector(".text-ui-fg-error")).toBeTruthy()
  })

  it.each(["", "1,5"])("a quantity of \"%s\" isn't saved", async (text) => {
    const { line, quantity, save } = editFirstLine()
    type(quantity, text)
    save()
    await settle()

    expect(update).not.toHaveBeenCalled()
    expect(line.querySelector(".text-ui-fg-error")).toBeTruthy()
  })
})
