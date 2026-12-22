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
vi.mock("../../../../components/common/thumbnail", () => ({ Thumbnail: () => null }))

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

const kit = {
  id: "kit",
  quantity: 5,
  detail: { fulfilled_quantity: 0 },
  product_title: "kit",
  variant_title: "kit",
  variant: {
    manage_inventory: true,
    inventory_items: [
      { inventory_item_id: "iitem_x", required_quantity: 1 },
      { inventory_item_id: "iitem_y", required_quantity: 2 },
    ],
    inventory: [
      { id: "iitem_x", title: "Taza", location_levels: [{ location_id: "sloc_1", available_quantity: 9 }] },
      { id: "iitem_y", title: "Plato", location_levels: [{ location_id: "sloc_1", available_quantity: 1 }] },
    ],
  },
}

const press = () => fireEvent.click(screen.getByRole("button", { name: "orders.allocateItems.action" }))
const pickLocation = async () => {
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
  fireEvent.click(await screen.findByRole("option"))
}
const boxes = () => screen.getAllByRole<HTMLInputElement>("spinbutton")
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } })

afterEach(() => {
  cleanup()
  allocate.mockReset()
})

/** The real rows: which quantity is at fault, and the focus on it. */
describe("a quantity the location can't cover", () => {
  it("is marked in its row and takes the focus, with none available too", async () => {
    render(<OrderAllocateItemsForm order={{ id: "order_1", items: [line("a", 9), line("b", 0)] } as any} />)
    await pickLocation()
    type(boxes()[0], "1")
    type(boxes()[1], "1")

    press()

    await waitFor(() => expect(document.activeElement).toBe(boxes()[1]))
    expect(boxes()[1].getAttribute("aria-invalid")).toBe("true")
    expect(boxes()[0].getAttribute("aria-invalid")).not.toBe("true")
    expect(screen.getByRole("alert").textContent).toContain("orders.allocateItems.error.notEnoughStock")
    // It can't be put away and then pressed again in silence.
    expect(screen.getByRole("alert").querySelector("button")).toBeNull()

    type(boxes()[1], "0")
    expect(screen.queryByRole("alert")).toBeNull()
    expect(boxes()[1].getAttribute("aria-invalid")).not.toBe("true")
  })

  it("is shown when a search hid its row", async () => {
    render(<OrderAllocateItemsForm order={{ id: "order_1", items: [line("a", 9), line("b", 0)] } as any} />)
    await pickLocation()
    type(boxes()[0], "1")
    type(boxes()[1], "1")
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } })
    expect(boxes()).toHaveLength(1)

    press()

    await waitFor(() => expect(boxes()).toHaveLength(2))
    await waitFor(() => expect(document.activeElement).toBe(boxes()[1]))
  })

  it("opens the kit it is part of", async () => {
    render(<OrderAllocateItemsForm order={{ id: "order_1", items: [kit] } as any} />)
    await pickLocation()
    type(boxes()[0], "1")
    expect(boxes()).toHaveLength(1)

    press()

    await waitFor(() => expect(boxes()).toHaveLength(3))
    await waitFor(() => expect(document.activeElement).toBe(boxes()[2]))
    expect(allocate).not.toHaveBeenCalled()
  })
})
