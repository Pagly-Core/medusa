// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}
Element.prototype.scrollIntoView ??= () => {}

const allocate = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Header: () => null,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("../../../../hooks/api/reservations", () => ({
  useCreateReservationItem: () => ({ mutateAsync: allocate, isPending: false }),
}))
vi.mock("../../../../hooks/api/stock-locations", () => ({
  useStockLocations: () => ({ stock_locations: [{ id: "sloc_1", name: "Depósito" }] }),
}))
vi.mock("../../../../hooks/api/orders", () => ({ ordersQueryKeys: { details: () => ["orders"] } }))
vi.mock("../../../../lib/query-client", () => ({ queryClient: { invalidateQueries: vi.fn() } }))
vi.mock("../../../../hooks/use-document-direction", () => ({ useDocumentDirection: () => "ltr" }))
// A plain quantity per line, as the real row reports it.
vi.mock("../components/order-create-fulfillment-form/order-allocate-items-item", () => ({
  OrderAllocateItemsItem: ({ item, onQuantityChange }: any) =>
    item.variant.inventory.map((part: any, at: number) => (
      <input
        key={part.id}
        aria-label={at ? `${item.id}:${at}` : item.id}
        onChange={(e) =>
          onQuantityChange(part, item, item.variant.inventory.length > 1, Number(e.target.value))
        }
      />
    )),
}))

import { OrderAllocateItemsForm } from "../components/order-create-fulfillment-form/order-allocate-items-form"

const line = (id: string, available: number) => ({
  id,
  quantity: 5,
  detail: { fulfilled_quantity: 0 },
  product_title: id,
  variant_title: id,
  variant: {
    manage_inventory: true,
    inventory: [
      { id: `iitem_${id}`, location_levels: [{ location_id: "sloc_1", available_quantity: available }] },
    ],
  },
})

const order = { id: "order_1", items: [line("a", 2), line("b", 9)] } as any

const press = () => fireEvent.click(screen.getByRole("button", { name: "orders.allocateItems.action" }))
const pickLocation = async () => {
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
  fireEvent.click(await screen.findByRole("option"))
}

afterEach(() => {
  cleanup()
  allocate.mockReset()
})

describe("allocating an order's items", () => {
  it("asks for the location when none is chosen", async () => {
    render(<OrderAllocateItemsForm order={order} />)

    press()

    expect(await screen.findByText("orders.fulfillment.error.noLocation")).toBeTruthy()
    expect(allocate).not.toHaveBeenCalled()
  })

  it("says when a line asks for more than the location has, whichever was typed last", async () => {
    render(<OrderAllocateItemsForm order={order} />)
    await pickLocation()
    fireEvent.change(screen.getByLabelText("a"), { target: { value: "4" } })
    fireEvent.change(screen.getByLabelText("b"), { target: { value: "3" } })

    press()

    expect(await screen.findByText("orders.allocateItems.error.notEnoughStock")).toBeTruthy()
    expect(allocate).not.toHaveBeenCalled()

    allocate.mockResolvedValue({})
    fireEvent.change(screen.getByLabelText("a"), { target: { value: "2" } })
    press()
    await waitFor(() => expect(allocate).toHaveBeenCalledTimes(2))
  })

  it("never allocates less than nothing, nor more than the order needs", async () => {
    render(<OrderAllocateItemsForm order={order} />)
    await pickLocation()
    fireEvent.change(screen.getByLabelText("a"), { target: { value: "-1" } })
    fireEvent.change(screen.getByLabelText("b"), { target: { value: "8" } })

    press()
    expect(await screen.findByText("orders.allocateItems.error.quantityNotAllocated")).toBeTruthy()

    fireEvent.change(screen.getByLabelText("a"), { target: { value: "1" } })
    press()
    expect(await screen.findByText("orders.allocateItems.error.pastTheOrder")).toBeTruthy()
    expect(allocate).not.toHaveBeenCalled()
  })

  it("takes a kit whole: up to what its parts add up to, and a part at 0 is sent with the rest", async () => {
    allocate.mockResolvedValue({})
    const levels = [{ location_id: "sloc_1", available_quantity: 99 }]
    const kit = {
      ...line("kit", 99),
      variant: {
        manage_inventory: true,
        inventory: [
          { id: "iitem_x", location_levels: levels },
          { id: "iitem_y", location_levels: levels },
        ],
        inventory_items: [
          { inventory_item_id: "iitem_x", required_quantity: 2 },
          { inventory_item_id: "iitem_y", required_quantity: 1 },
        ],
      },
    }
    // The second part, as its own box in the row sets it.
    const parts = render(<OrderAllocateItemsForm order={{ id: "order_1", items: [kit] } as any} />)
    await pickLocation()
    fireEvent.change(parts.getByLabelText("kit:1"), { target: { value: "0" } })

    // Five kits take ten of the first part.
    fireEvent.change(parts.getByLabelText("kit"), { target: { value: "11" } })
    press()
    expect(await screen.findByText("orders.allocateItems.error.pastTheOrder")).toBeTruthy()

    fireEvent.change(parts.getByLabelText("kit"), { target: { value: "10" } })
    press()
    await waitFor(() => expect(allocate).toHaveBeenCalledTimes(2))
    expect(allocate.mock.calls.map(([one]) => [one.inventory_item_id, one.quantity])).toEqual([
      ["iitem_x", 10],
      ["iitem_y", 0],
    ])
  })

  it("leaves a line at 0 out, and asks for a quantity when all are at 0", async () => {
    allocate.mockResolvedValue({})
    render(<OrderAllocateItemsForm order={order} />)
    await pickLocation()
    fireEvent.change(screen.getByLabelText("a"), { target: { value: "0" } })
    fireEvent.change(screen.getByLabelText("b"), { target: { value: "0" } })

    press()
    expect(await screen.findByText("orders.allocateItems.error.quantityNotAllocated")).toBeTruthy()
    expect(allocate).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("b"), { target: { value: "5" } })
    press()
    await waitFor(() => expect(allocate).toHaveBeenCalledTimes(1))
    expect(allocate.mock.calls[0][0]).toMatchObject({ line_item_id: "b", quantity: 5 })
  })
})
