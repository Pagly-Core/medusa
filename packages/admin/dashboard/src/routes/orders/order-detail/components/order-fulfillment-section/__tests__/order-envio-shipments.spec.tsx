// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { lazy } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { fulfillment, makeOrder, orderItem } from "../../../__fixtures__/order"
import { OrderFulfillmentSection } from "../order-fulfillment-section"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}))

const zones = vi.hoisted(() => {
  // The backend behind a path of its own, as the SDK takes it.
  ;(globalThis as Record<string, unknown>).__BACKEND_URL__ =
    "https://api.tienda.uy/pagly/"
  return { parts: [] as unknown[], print: [] as unknown[] }
})
const cancelShipment = vi.hoisted(() => vi.fn())

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) =>
      zone === "order.shipment.print" ? zones.print : zones.parts,
  }),
}))

vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrderFulfillment: () => ({ mutateAsync: cancelShipment }),
  useMarkOrderFulfillmentAsDelivered: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock("../../../../../../hooks/api/stock-locations", () => ({
  useStockLocation: () => ({
    stock_location: { id: "sloc_1", name: "Depósito Cordón" },
    isError: false,
  }),
}))

afterEach(() => {
  cleanup()
  zones.parts = []
  zones.print = []
  vi.restoreAllMocks()
})

const LABEL = {
  tracking_number: "UES1796620627684",
  tracking_url: "https://ues.com.uy/rastreo/UES1796620627684",
  label_url: "https://ues.com.uy/etiquetas/UES1796620627684.pdf",
}

/** The screenshot's order: one UES label made, nothing shipped yet. */
const labelled = (over: Record<string, unknown> = {}) =>
  makeOrder({
    fulfillment_status: "fulfilled",
    items: [
      orderItem("item_mug", {
        detail: { fulfilled_quantity: 2, shipped_quantity: 0 },
      }),
    ],
    fulfillments: [
      fulfillment("ful_1", {
        location_id: "sloc_1",
        provider_id: "ues_ues",
        labels: [LABEL],
        items: [{ line_item_id: "item_mug", title: "Blanca", quantity: 2 }],
        ...over,
      }),
    ],
  })

const renderEnvio = (order: any) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <OrderFulfillmentSection order={order} />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Envío: one shipment said once", () => {
  it("names each print button by its guía when a shipment has several labels", () => {
    const second = {
      ...LABEL,
      tracking_number: "UES2",
      label_url: "https://ues.com.uy/etiquetas/UES2.pdf",
    }
    renderEnvio(labelled({ labels: [LABEL, second] }))
    const prints = screen.getAllByRole("link", {
      name: /orders\.shipping\.printLabel/,
    })
    expect(prints.map((print) => print.textContent)).toEqual([
      "orders.shipping.printLabel UES1796620627684",
      "orders.shipping.printLabel UES2",
    ])
  })

  it("draws no card when there is nothing to ship, prepare or say", () => {
    const { container } = renderEnvio(
      makeOrder({
        shipping_methods: [],
        fulfillments: [],
        items: [orderItem("item_mug", { detail: { fulfilled_quantity: 2 } })],
      })
    )
    expect(container.textContent).toBe("")
  })

  it("shows the guía once, as the tracking link", () => {
    renderEnvio(labelled())
    const guides = screen.getAllByText("UES1796620627684")
    expect(guides).toHaveLength(1)
    expect(guides[0].closest("a")?.getAttribute("href")).toBe(LABEL.tracking_url)
  })

  it("prints the label from a named button, with no bare 'Label' link", () => {
    renderEnvio(labelled())
    const print = screen.getByRole("link", { name: "orders.shipping.printLabel" })
    expect(print.getAttribute("href")).toBe(LABEL.label_url)
    expect(screen.queryByText("Label")).toBeNull()
  })

  // A label Pagly keeps (Correo, DAC) is stored by its route in the backend.
  const KEPT = "/admin/carrier-shipments/carshp_1/label?file=file_1"

  it("prints a label the backend keeps from the backend's own address", () => {
    renderEnvio(labelled({ labels: [{ ...LABEL, label_url: KEPT }] }))

    expect(
      screen
        .getByRole("link", { name: "orders.shipping.printLabel" })
        .getAttribute("href")
    ).toBe(`https://api.tienda.uy/pagly${KEPT}`)
  })

  it.each([
    "",
    "#",
    "admin/label",
    "//evil.example/label",
    "/\\evil.example/label",
    "/\t/evil.example/label",
    "javascript:alert(1)",
  ])("offers no print button for the address %j", (label_url) => {
    renderEnvio(labelled({ labels: [{ ...LABEL, label_url }] }))

    expect(
      screen.queryByRole("link", { name: "orders.shipping.printLabel" })
    ).toBeNull()
  })

  it("doesn't name the provider again: the method already says it", () => {
    renderEnvio(labelled())
    expect(screen.queryByText("fields.provider")).toBeNull()
  })

  it("has one status for the shipment", () => {
    renderEnvio(labelled())
    expect(
      screen.getAllByText("orders.fulfillment.status.awaitingShipping")
    ).toHaveLength(1)
  })

  it("offers Marcar como enviado on a shipment that hasn't left", () => {
    renderEnvio(labelled())
    expect(
      screen.getByRole("button", { name: "orders.fulfillment.markAsShipped" })
    ).toBeTruthy()
  })

  it("doesn't list the items or where they leave from when one shipment carries the whole order", () => {
    renderEnvio(labelled())
    expect(screen.queryByText("orders.fulfillment.itemsLabel")).toBeNull()
    expect(screen.queryByText(/2x Taza/)).toBeNull()
    expect(screen.queryByText("Depósito Cordón")).toBeNull()
  })

  it("lists the items and where they leave from when a shipment carries part of the order", () => {
    const order = labelled()
    order.items = [
      orderItem("item_mug", { quantity: 3, detail: { fulfilled_quantity: 2 } }),
    ]
    renderEnvio(order)
    expect(screen.getByText(/2x/)).toBeTruthy()
    expect(screen.getByText(/Depósito Cordón/)).toBeTruthy()
  })

  it("doesn't count an item an order edit removed (quantity 0) as missing from the shipment", () => {
    const order = labelled()
    order.items = [
      orderItem("item_mug", { detail: { fulfilled_quantity: 2 } }),
      orderItem("item_gone", { quantity: 0, detail: { fulfilled_quantity: 0 } }),
    ]
    renderEnvio(order)
    expect(screen.queryByText(/2x/)).toBeNull()
    expect(screen.queryByText(/Depósito Cordón/)).toBeNull()
  })

  it("numbers only live shipments: a canceled one redone in full is one shipment again", () => {
    const order = labelled({ canceled_at: "2026-12-07T10:00:00.000Z" })
    order.fulfillments = [
      ...order.fulfillments,
      fulfillment("ful_2", {
        location_id: "sloc_1",
        labels: [{ ...LABEL, tracking_number: "UES2" }],
        items: [{ line_item_id: "item_mug", title: "Blanca", quantity: 2 }],
      }),
    ]
    renderEnvio(order)
    expect(screen.queryByText(/orders\.shipping\.shipmentOf/)).toBeNull()
    expect(screen.queryByText(/2x/)).toBeNull()
  })

  it("says no guía for a label without a tracking number", () => {
    renderEnvio(labelled({ labels: [{ ...LABEL, tracking_number: "" }] }))
    expect(screen.queryByText("orders.shipping.guide")).toBeNull()
    expect(
      screen.getByRole("link", { name: "orders.shipping.printLabel" })
    ).toBeTruthy()
  })

  it("draws no card for a canceled order with no method and no shipments, plugin parts or not", () => {
    zones.parts = [() => null]
    const { container } = renderEnvio(
      makeOrder({
        status: "canceled",
        shipping_methods: [],
        fulfillments: [],
      })
    )
    expect(container.textContent).toBe("")
  })

  it("keeps a canceled shipment's guía as plain text, with no buttons", () => {
    renderEnvio(labelled({ canceled_at: "2026-12-07T10:00:00.000Z" }))
    const guide = screen.getByText("UES1796620627684")
    expect(guide.closest("a")).toBeNull()
    expect(
      screen.queryByRole("link", { name: "orders.shipping.printLabel" })
    ).toBeNull()
    expect(
      screen.queryByRole("button", { name: "orders.fulfillment.markAsShipped" })
    ).toBeNull()
    expect(buttonsOf("ful_1")).toEqual([])
  })
})

/** Each shipment's own buttons, in order (the one that copies the guía aside). */
const buttonsOf = (id: string) =>
  within(screen.getByTestId(`shipment-${id}`))
    .queryAllByRole("button")
    .map((button) => button.textContent)
    .filter(Boolean)

describe("Envío: what can be done with a shipment is by its name, not in a menu", () => {
  const CANCEL = "orders.fulfillment.cancelAction"
  const DELIVERED = "orders.fulfillment.markAsDelivered"
  const SHIPPED = "orders.fulfillment.markAsShipped"

  it("one prepared can be canceled, delivered or sent", () => {
    renderEnvio(labelled())
    expect(buttonsOf("ful_1")).toEqual([CANCEL, DELIVERED, SHIPPED])
  })

  it.each([
    ["on its way", { shipped_at: "2026-12-07T10:00:00.000Z" }, [DELIVERED]],
    [
      "delivered",
      {
        shipped_at: "2026-12-07T10:00:00.000Z",
        delivered_at: "2026-12-08T10:00:00.000Z",
      },
      [],
    ],
    [
      "to be picked up",
      {
        shipping_option: {
          service_zone: { fulfillment_set: { type: "pickup" } },
        },
      },
      [CANCEL, "orders.fulfillment.markAsPickedUp"],
    ],
  ])("one %s", (_, over, names) => {
    renderEnvio(labelled(over))
    expect(buttonsOf("ful_1")).toEqual(names)
  })

  it("asks before canceling the preparation, by the action's name", async () => {
    renderEnvio(labelled())
    await userEvent.click(screen.getByRole("button", { name: CANCEL }))

    const ask = within(await screen.findByRole("alertdialog"))
    expect(cancelShipment).not.toHaveBeenCalled()
    expect(ask.getByRole("button", { name: "orders.actions.goBack" })).toBeTruthy()
    await userEvent.click(ask.getByRole("button", { name: CANCEL }))
    expect(cancelShipment).toHaveBeenCalledTimes(1)
  })
})

describe("Envío: several shipments", () => {
  const two = () => {
    const order = labelled()
    order.items = [
      orderItem("item_mug", { detail: { fulfilled_quantity: 2 } }),
      orderItem("item_apron", {
        title: "Delantal de lino",
        product_title: "Delantal de lino",
        quantity: 1,
        detail: { fulfilled_quantity: 1 },
      }),
    ]
    order.fulfillments = [
      ...order.fulfillments,
      fulfillment("ful_2", {
        location_id: "sloc_1",
        shipped_at: "2026-12-07T11:00:00.000Z",
        labels: [{ ...LABEL, tracking_number: "UES1796620630011" }],
        items: [{ line_item_id: "item_apron", title: "Arena · M", quantity: 1 }],
      }),
    ]
    return order
  }

  it("gives each shipment its own status, items, origin and guía", () => {
    renderEnvio(two())
    const first = screen.getByTestId("shipment-ful_1")
    const second = screen.getByTestId("shipment-ful_2")
    expect(
      within(first).getByText("orders.fulfillment.status.awaitingShipping")
    ).toBeTruthy()
    expect(within(second).getByText("orders.fulfillment.status.shipped")).toBeTruthy()
    expect(within(first).getByText("UES1796620627684")).toBeTruthy()
    expect(within(second).getByText("UES1796620630011")).toBeTruthy()
    expect(within(second).getByText(/1x Arena · M/)).toBeTruthy()
    expect(within(second).getByText(/Depósito Cordón/)).toBeTruthy()
  })

  it("offers Marcar como enviado only on the shipment that hasn't left", () => {
    renderEnvio(two())
    expect(
      within(screen.getByTestId("shipment-ful_1")).getByRole("button", {
        name: "orders.fulfillment.markAsShipped",
      })
    ).toBeTruthy()
    expect(
      within(screen.getByTestId("shipment-ful_2")).queryByRole("button", {
        name: "orders.fulfillment.markAsShipped",
      })
    ).toBeNull()
  })
})

/**
 * Pagly: a plugin part in `order.shipment.print` prints a shipment's labels
 * in place of the links that open each one in a new tab.
 */
describe("Envío: a plugin prints a shipment's labels", () => {
  const PRINT = "orders.shipping.printLabel"

  it("replaces the shipment's print links, with the order, the shipment and the labels it can print", () => {
    const seen = vi.fn()
    zones.print = [
      (props: unknown) => {
        seen(props)
        return <button>print</button>
      },
    ]
    const guideOnly = { ...LABEL, tracking_number: "UES2", label_url: "#" }
    const order = labelled({ labels: [LABEL, guideOnly] })
    renderEnvio(order)

    expect(screen.getAllByRole("button", { name: "print" })).toHaveLength(1)
    expect(screen.queryByRole("link", { name: new RegExp(PRINT) })).toBeNull()
    expect(seen.mock.lastCall![0]).toEqual({
      order,
      fulfillment: order.fulfillments[0],
      labels: [LABEL],
    })
    expect(
      screen.getByRole("button", { name: "orders.fulfillment.markAsShipped" })
    ).toBeTruthy()
  })

  it("gets a label the backend keeps with its whole address", () => {
    const seen = vi.fn()
    zones.print = [
      (props: unknown) => {
        seen(props)
        return <button>print</button>
      },
    ]
    const label_url = "/admin/carrier-shipments/carshp_1/label?file=file_1"
    renderEnvio(labelled({ labels: [{ ...LABEL, label_url }] }))

    expect(screen.getAllByRole("button", { name: "print" })).toHaveLength(1)
    expect(seen.mock.lastCall![0].labels).toEqual([
      { ...LABEL, label_url: `https://api.tienda.uy/pagly${label_url}` },
    ])
  })

  it("can load on demand, without taking the page with it", async () => {
    zones.print = [
      lazy(async () => ({ default: () => <button>print</button> })),
    ]
    renderEnvio(labelled())

    // The rest of the shipment is there while the part loads.
    expect(
      screen.queryByRole("button", { name: "orders.fulfillment.markAsShipped" })
    ).toBeTruthy()
    expect(await screen.findByRole("button", { name: "print" })).toBeTruthy()
  })

  it("isn't asked for a shipment with nothing to print, canceled or without a label", () => {
    zones.print = [() => <button>print</button>]
    renderEnvio(labelled({ canceled_at: "2026-12-07T10:00:00.000Z" }))
    renderEnvio(labelled({ labels: [] }))

    expect(screen.queryByRole("button", { name: "print" })).toBeNull()
  })

  it("leaves today's links when the plugin's part breaks", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    zones.print = [
      () => {
        throw new Error("broken")
      },
    ]
    renderEnvio(labelled())

    expect(
      screen.getByRole("link", { name: PRINT }).getAttribute("href")
    ).toBe(LABEL.label_url)
  })
})
