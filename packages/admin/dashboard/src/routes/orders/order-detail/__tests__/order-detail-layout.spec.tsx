// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeOrder } from "../__fixtures__/order"
import { OrderDetail } from "../order-detail"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: () => undefined,
  useParams: () => ({ id: "order_1" }),
  Outlet: () => <div data-testid="outlet" />,
}))

const read = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))

vi.mock("../../../../hooks/api/orders", () => ({
  useOrder: () => ({
    order: makeOrder(),
    isLoading: false,
    isError: false,
    ...read.current,
  }),
  useOrderPreview: () => ({ order: { id: "order_1" }, isLoading: false }),
}))

vi.mock("../../../../hooks/api/plugins", () => ({
  usePlugins: () => ({ plugins: [] }),
}))

const parts = vi.hoisted(() => ({
  current: {} as Record<string, unknown[]>,
}))

vi.mock("../../../../providers/extension-provider", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useExtension: () => ({
    getWidgets: (zone: string) => parts.current[zone] ?? [],
    getDisplays: () => [],
    getMenu: () => [],
  }),
}))

vi.mock("../../../../components/layout-composer", () => ({
  LayoutComposer: () => <div data-testid="layout-composer" />,
  detailPageDefaultEntries: () => null,
}))

const { markerModule } = vi.hoisted(() => ({
  markerModule: (name: string, id: string) => async () => {
    const { createElement } = await import("react")
    return { [name]: () => createElement("div", { "data-testid": id }) }
  },
}))

vi.mock("../components/order-general-section", markerModule("OrderGeneralSection", "header"))
vi.mock("../components/order-progress", () => ({
  OrderProgress: ({ reversals }: { reversals?: ReactNode }) => (
    <div data-testid="progress">{reversals}</div>
  ),
}))
vi.mock("../components/order-summary-section", () => ({
  OrderSummarySection: ({ reversalsShown }: { reversalsShown?: boolean }) => (
    <div data-testid="products" data-reversals-shown={!!reversalsShown} />
  ),
}))
vi.mock("../components/order-fulfillment-section", markerModule("OrderFulfillmentSection", "shipping"))
vi.mock("../components/order-payment-section", markerModule("OrderPaymentSection", "payment"))
vi.mock("../components/order-customer-section", markerModule("OrderCustomerSection", "customer"))
vi.mock("../components/order-activity-section", markerModule("OrderActivitySection", "activity"))

afterEach(() => {
  cleanup()
  parts.current = {}
  read.current = {}
  vi.restoreAllMocks()
})

const order = (ids: string[]) => {
  const all = screen.getAllByTestId(/.+/).map((el) => el.dataset.testid)
  return all.filter((id) => ids.includes(id!))
}

describe("OrderDetail", () => {
  it("lays the order out as the approved design, with no drag-and-drop layout", () => {
    render(<OrderDetail />)

    expect(screen.queryByTestId("layout-composer")).toBeNull()
    expect(
      order(["header", "progress", "activity", "shipping", "payment", "products"])
    ).toEqual(["header", "progress", "activity", "shipping", "payment", "products"])
  })

  it("puts Envío in the main column, where its buttons are, and the customer on the side", () => {
    render(<OrderDetail />)

    const side = screen.getByTestId("customer").closest("[data-side]")!
    expect(side).toBeTruthy()
    expect(side.contains(screen.getByTestId("shipping"))).toBe(false)
  })

  it("draws the side column plain, without a card per section", () => {
    render(<OrderDetail />)

    const side = screen.getByTestId("customer").closest("[data-side]")!
    expect(side.getAttribute("data-side")).toBe("plain")
  })

  it("puts the side column after the main one, so a phone reads the next step first", () => {
    render(<OrderDetail />)

    const ids = screen.getAllByTestId(/.+/).map((el) => el.dataset.testid)
    expect(ids.indexOf("products")).toBeLessThan(ids.indexOf("customer"))
  })

  it("ends the side column with the plugin cards placed in order.details.side", () => {
    const Card = ({ data }: { data: { id: string } }) => (
      <div data-testid="side-card">{data.id}</div>
    )
    parts.current = { "order.details.side": [Card] }

    render(<OrderDetail />)

    expect(order(["customer", "side-card"])).toEqual(["customer", "side-card"])
    expect(
      screen.getByTestId("side-card").closest('[data-side="plain"]')
    ).toBeTruthy()
    expect(screen.getByTestId("side-card").textContent).toBe("order_1")
  })

  describe("the return and exchange cards", () => {
    const shownInProducts = () =>
      screen.getByTestId("products").dataset.reversalsShown === "true"

    it("are core's own without a plugin", () => {
      render(<OrderDetail />)

      expect(screen.getByTestId("progress").textContent).toBe("")
      expect(shownInProducts()).toBe(false)
    })

    it("are the first plugin's in order.reversals, under the order's steps", () => {
      parts.current = {
        "order.reversals": [
          ({ order }: { order: { id: string } }) => <p>cards of {order.id}</p>,
          () => <p>second</p>,
        ],
      }
      render(<OrderDetail />)

      expect(screen.getByTestId("progress").textContent).toBe(
        "cards of order_1"
      )
      expect(shownInProducts()).toBe(true)
    })

    it("are core's again when the plugin's break: a return can always be received", () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined)
      parts.current = {
        "order.reversals": [
          () => {
            throw new Error("broken")
          },
        ],
      }
      render(<OrderDetail />)

      expect(screen.getByTestId("progress").textContent).toBe("")
      expect(shownInProducts()).toBe(false)
    })

    it("are core's on a canceled order", () => {
      read.current = { order: makeOrder({ status: "canceled" }) }
      parts.current = { "order.reversals": [() => <p>cards</p>] }
      render(<OrderDetail />)

      expect(screen.queryByText("cards")).toBeNull()
      expect(shownInProducts()).toBe(false)
    })
  })

  it("stays as it was when reading the order again fails", () => {
    read.current = { isError: true, error: new Error("offline") }
    render(<OrderDetail />)

    expect(screen.getByTestId("shipping")).toBeTruthy()
    expect(screen.getByTestId("outlet")).toBeTruthy()
  })

  it("fails when there is no order to show", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    read.current = {
      order: undefined,
      isError: true,
      error: new Error("offline"),
    }

    expect(() => render(<OrderDetail />)).toThrow("offline")
  })

  it("keeps the outlet for the order's drawers", () => {
    render(<OrderDetail />)
    expect(screen.getByTestId("outlet")).toBeTruthy()
  })
})
