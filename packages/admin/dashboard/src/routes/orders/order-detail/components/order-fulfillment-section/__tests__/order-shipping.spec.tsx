// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fulfillment, makeOrder, orderItem } from "../../../__fixtures__/order"
import { OrderFulfillmentSection } from "../order-fulfillment-section"

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}))

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))

vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrderFulfillment: () => ({ mutateAsync: vi.fn() }),
  useMarkOrderFulfillmentAsDelivered: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock("../../../../../../hooks/api/stock-locations", () => ({
  useStockLocation: () => ({
    stock_location: { id: "sloc_1", name: "Depósito Cordón" },
    isError: false,
  }),
}))

beforeEach(() => {
  zones.current = {}
})

afterEach(() => {
  cleanup()
})

const renderShipping = (order = makeOrder()) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <OrderFulfillmentSection order={order} />
      </TooltipProvider>
    </MemoryRouter>
  )

const twoShipments = () =>
  makeOrder({
    fulfillment_status: "shipped",
    items: [
      orderItem("item_mug", {
        detail: { fulfilled_quantity: 2, shipped_quantity: 2 },
      }),
      orderItem("item_apron", {
        title: "Delantal de lino",
        quantity: 1,
        detail: { fulfilled_quantity: 1, shipped_quantity: 1 },
      }),
    ],
    fulfillments: [
      fulfillment("ful_1", {
        location_id: "sloc_1",
        shipped_at: "2026-11-21T10:00:00.000Z",
        items: [{ line_item_id: "item_mug", title: "Blanca", quantity: 2 }],
      }),
      fulfillment("ful_2", {
        location_id: "sloc_1",
        shipped_at: "2026-11-21T11:00:00.000Z",
        items: [
          { line_item_id: "item_apron", title: "Arena · M", quantity: 1 },
        ],
      }),
    ],
  })

/** One of the order's methods: the fixture's own, with another ID, name, date or detail. */
const method = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  ...makeOrder().shipping_methods[0],
  id,
  name,
  ...over,
})

describe("OrderFulfillmentSection as Envío", () => {
  it("is one card titled Envío", () => {
    renderShipping()
    expect(
      screen.getAllByRole("heading", { name: "orders.shipping.title" })
    ).toHaveLength(1)
  })

  it("says how it ships in one line, and leaves the address to the side column", () => {
    renderShipping()
    expect(screen.getByText("UES a domicilio")).toBeTruthy()
    expect(screen.queryByText("orders.shipping.method")).toBeNull()
    expect(screen.queryByText("orders.shipping.recipient")).toBeNull()
    expect(screen.queryByText(/Av\. 18 de Julio 1234/)).toBeNull()
  })

  it("lists every method the order ships with, oldest first, without reordering the order's own list", () => {
    const order = makeOrder({
      shipping_methods: [
        method("sm_2", "Envío de adornos", {
          created_at: "2026-12-21T10:00:01.000Z",
        }),
        method("sm_1", "Envío de árbol · Montevideo", {
          created_at: "2026-12-21T10:00:00.000Z",
        }),
      ],
    })
    renderShipping(order)

    const tree = screen.getByText("Envío de árbol · Montevideo")
    const ornaments = screen.getByText("Envío de adornos")
    expect(
      tree.compareDocumentPosition(ornaments) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(order.shipping_methods.map((sm: any) => sm.id)).toEqual([
      "sm_2",
      "sm_1",
    ])
  })

  it("leaves out the method of a return, also when an exchange or a claim asked for it", () => {
    renderShipping(
      makeOrder({
        shipping_methods: [
          method("sm_ret", "Retiro en domicilio", {
            detail: { return_id: "ret_1" },
          }),
          method("sm_exc_in", "Vuelta del cambio", {
            detail: { return_id: "ret_2", exchange_id: "exc_1" },
          }),
          method("sm_claim_in", "Vuelta del reclamo", {
            detail: { return_id: "ret_3", claim_id: "claim_1" },
          }),
          method("sm_1", "UES a domicilio"),
        ],
      })
    )

    expect(screen.getByText("UES a domicilio")).toBeTruthy()
    expect(screen.queryByText("Retiro en domicilio")).toBeNull()
    expect(screen.queryByText("Vuelta del cambio")).toBeNull()
    expect(screen.queryByText("Vuelta del reclamo")).toBeNull()
  })

  it("lists what an exchange or a claim sends to the customer, and says in words which it is", () => {
    renderShipping(
      makeOrder({
        shipping_methods: [
          method("sm_1", "UES a domicilio"),
          method("sm_exc", "UES a domicilio", {
            detail: { exchange_id: "exc_1" },
          }),
          method("sm_claim", "UES a domicilio", {
            detail: { claim_id: "claim_1" },
          }),
        ],
      })
    )

    const rows = screen.getAllByText(/^UES a domicilio/)
    expect(rows.map((row) => row.textContent)).toEqual([
      "UES a domicilio",
      "UES a domicilio (orders.shipping.exchange)",
      "UES a domicilio (orders.shipping.claim)",
    ])
  })

  it("shows a single method as a plain name in one row", () => {
    renderShipping()
    const name = screen.getByText("UES a domicilio")
    expect(name.innerHTML).toBe("UES a domicilio")
    expect(name.parentElement!.className).toBe("px-6 py-4")
    expect(name.parentElement!.children).toHaveLength(1)
  })

  it("doesn't list the products again while nothing has left", () => {
    renderShipping()
    expect(screen.queryByText("orders.fulfillment.unfulfilledItems")).toBeNull()
    expect(screen.queryByText("Taza de cerámica")).toBeNull()
  })

  it("has preparing as a button by its name, with no menu", () => {
    renderShipping()
    expect(
      screen
        .getByRole("link", { name: "orders.fulfillment.fulfillItems" })
        .getAttribute("href")
    ).toBe("/orders/order_1/fulfillment?requires_shipping=true")
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.queryByText("orders.fulfillment.awaitingFulfillmentBadge")).toBeNull()
  })

  it("numbers shipments when there are several", () => {
    renderShipping(twoShipments())
    expect(
      screen.getByText('orders.shipping.shipmentOf {"n":1,"total":2}')
    ).toBeTruthy()
    expect(
      screen.getByText('orders.shipping.shipmentOf {"n":2,"total":2}')
    ).toBeTruthy()
  })

  it("doesn't number a single shipment", () => {
    const order = twoShipments()
    order.fulfillments = order.fulfillments.slice(0, 1)
    renderShipping(order)
    expect(screen.queryByText(/orders\.shipping\.shipmentOf/)).toBeNull()
  })

  it("tells apart preparing what ships and what doesn't", () => {
    const order = makeOrder() as any
    order.items[1].requires_shipping = false
    renderShipping(order)
    expect(
      screen
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      [
        "orders.fulfillment.fulfillItems",
        "/orders/order_1/fulfillment?requires_shipping=true",
      ],
      [
        "orders.fulfillment.fulfillUnshipped",
        "/orders/order_1/fulfillment?requires_shipping=false",
      ],
    ])
  })

  it("says plainly to prepare what doesn't ship when it is all there is", () => {
    const order = makeOrder() as any
    order.items.forEach((item: any) => (item.requires_shipping = false))
    renderShipping(order)
    expect(
      screen
        .getByRole("link", { name: "orders.fulfillment.fulfillItems" })
        .getAttribute("href")
    ).toBe("/orders/order_1/fulfillment?requires_shipping=false")
  })

  it("puts plugin shipping parts inside the card, with the order", () => {
    const seen: string[] = []
    const Labels = ({ data }: any) => {
      seen.push(data.id)
      return <div data-testid="carrier-labels" />
    }
    zones.current = { "order.details.shipping": [Labels] }

    renderShipping()

    expect(screen.getByTestId("carrier-labels")).toBeTruthy()
    expect(seen[0]).toBe("order_1")
  })
})
