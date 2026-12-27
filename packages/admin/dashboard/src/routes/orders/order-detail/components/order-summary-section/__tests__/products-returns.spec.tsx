// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { makeOrder, orderItem } from "../../../__fixtures__/order"
import { OrderSummarySection } from "../order-summary-section"

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))
const read = vi.hoisted(() => ({
  preview: undefined as any,
  returns: [] as any[],
  exchanges: [] as any[],
  claims: [] as any[],
}))

vi.mock("../../../../../../lib/client", () => ({
  sdk: { client: { fetch: async () => ({ labels: [] }) } },
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "es" },
  }),
}))
vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))
vi.mock("../../../../../../hooks/api/reservations", () => ({
  useReservationItems: () => ({ reservations: [] }),
}))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrder: () => ({ mutateAsync: vi.fn() }),
  useOrderPreview: () => ({ order: read.preview }),
}))
vi.mock("../../../../../../hooks/api/returns", () => ({
  useReturns: () => ({ returns: read.returns }),
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useClaims: () => ({ claims: read.claims }),
}))
vi.mock("../../../../../../hooks/api/exchanges", () => ({
  useExchanges: () => ({ exchanges: read.exchanges }),
}))
vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({ getRelativeDate: () => "", getFullDate: () => "" }),
}))
vi.mock("../return-info-popover", () => ({ default: () => null }))

const line = (detail: Record<string, number>) =>
  makeOrder({ items: [orderItem("item_mug", { detail })] })

const show = (order: any, props: Record<string, unknown> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TooltipProvider>
          <OrderSummarySection order={order} plugins={[]} {...props} />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

const RETURN = "orders.returns.create"
const CREATE = "orders.reversal.create"
const EDIT = "orders.summary.editOrder"

/** An action of the card that can be done is a link; one that can't is a button that says why. */
const link = (name: string) =>
  screen.queryByRole("link", { name })?.getAttribute("href")
const isOff = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-disabled") === "true"

beforeEach(() => {
  zones.current = {}
  Object.assign(read, {
    preview: undefined,
    returns: [],
    exchanges: [],
    claims: [],
  })
})

afterEach(cleanup)

describe("what can be done with the products", () => {
  it("offers no return of units a claim left with the customer", async () => {
    read.claims = [
      {
        id: "claim_1",
        claim_items: [{ item_id: "item_mug", quantity: 1 }],
        additional_items: [],
      },
    ]
    show(line({ shipped_quantity: 2, return_received_quantity: 1 }))

    expect(isOff(RETURN)).toBe(true)
  })

  it("still offers the rest when the claim got its units back", async () => {
    read.claims = [
      {
        id: "claim_1",
        claim_items: [{ item_id: "item_mug", quantity: 1 }],
        return: { items: [{ item_id: "item_mug", quantity: 1 }] },
        additional_items: [],
      },
    ]
    show(line({ shipped_quantity: 2, return_received_quantity: 1 }))

    expect(link(RETURN)).toBeTruthy()
  })

  it("offers the units of a return closed as canceled again, and says nothing of it by the product", async () => {
    read.returns = [
      {
        id: "ret_1",
        status: "canceled",
        canceled_at: "2026-12-24T10:00:00.000Z",
        items: [{ item_id: "item_mug", quantity: 2, received_quantity: 0 }],
      },
    ]
    show(line({ shipped_quantity: 2, delivered_quantity: 2 }))

    expect(link(RETURN)).toBeTruthy()
    expect(
      screen.queryByText(/returnRequestedInfo|returnReceivedInfo/)
    ).toBeNull()
  })

  it("has no menu: the edit is a pencil and the return a button", () => {
    show(line({ shipped_quantity: 2, delivered_quantity: 2 }))

    expect(link(EDIT)).toBe("/orders/order_1/edits")
    expect(link(RETURN)).toBe("/orders/order_1/returns")
    expect(link(CREATE)).toBeUndefined()
    expect(document.querySelector("[aria-haspopup=menu]")).toBeNull()
  })

  it("continues an edit left half made", () => {
    read.preview = {
      order_change: { id: "ordch_1", change_type: "edit", status: "pending" },
    }
    show(line({ shipped_quantity: 2 }))

    expect(link("orders.summary.editOrderContinue")).toBe(
      "/orders/order_1/edits"
    )
  })

  it("says why the order can't be edited while a return is half made", async () => {
    read.preview = {
      order_change: {
        id: "ordch_1",
        change_type: "return",
        return_id: "ret_1",
        status: "pending",
      },
    }
    show(line({ shipped_quantity: 2 }))

    expect(isOff(EDIT)).toBe(true)
    await userEvent.click(screen.getByRole("button", { name: EDIT }))
    expect(
      await screen.findByText("orders.actions.off.open.return")
    ).toBeTruthy()
  })

  describe("with a plugin in order.reversal", () => {
    beforeEach(() => {
      zones.current = { "order.reversal": [() => null] }
    })

    it("offers Return or exchange in place of Create return", () => {
      show(line({ shipped_quantity: 2, delivered_quantity: 2 }))

      expect(link(CREATE)).toBe("/orders/order_1/reversal")
      expect(link(RETURN)).toBeUndefined()
    })

    it("offers it as soon as something was sent, delivered or not", () => {
      show(line({ shipped_quantity: 1 }))

      expect(link(CREATE)).toBeTruthy()
    })

    it("offers it with a change half made: the plugin's screen says what is in the way", () => {
      read.preview = {
        order_change: { id: "ordch_1", change_type: "edit", status: "pending" },
      }
      show(line({ shipped_quantity: 2 }))

      expect(link(CREATE)).toBeTruthy()
    })

    it.each([
      ["nothing was sent", { fulfilled_quantity: 2 }, "nothingSent"],
      [
        "everything is back or on its way",
        {
          shipped_quantity: 2,
          return_received_quantity: 1,
          return_requested_quantity: 1,
        },
        "nothingLeft",
      ],
    ])("is off when %s, and pressing it says so", async (_, detail, why) => {
      show(line(detail))

      expect(link(CREATE)).toBeUndefined()
      expect(isOff(CREATE)).toBe(true)
      await userEvent.click(screen.getByRole("button", { name: CREATE }))
      expect(await screen.findByText(`orders.reversal.${why}`)).toBeTruthy()
    })

    it("offers neither on a canceled order", () => {
      show({ ...line({ shipped_quantity: 2 }), status: "canceled" })

      for (const name of [CREATE, EDIT]) {
        expect(link(name)).toBeUndefined()
        expect(screen.queryByRole("button", { name })).toBeNull()
      }
    })
  })
})

describe("the returns and exchanges under each product", () => {
  beforeEach(() => {
    read.returns = [
      {
        id: "return_1",
        status: "requested",
        items: [{ id: "ri_1", item_id: "item_mug", quantity: 1 }],
      },
      {
        id: "return_claim",
        claim_id: "claim_1",
        status: "received",
        items: [{ id: "ri_2", item_id: "item_mug", received_quantity: 1 }],
      },
    ]
    read.exchanges = [
      {
        id: "exc_1",
        additional_items: [{ item: { id: "item_mug" }, quantity: 1 }],
      },
    ]
    read.claims = [
      {
        id: "claim_1",
        additional_items: [{ item: { id: "item_mug" }, quantity: 1 }],
      },
    ]
  })

  it("draws them all by itself", () => {
    show(line({ shipped_quantity: 2 }))

    expect(screen.getByText("orders.returns.returnRequestedInfo")).toBeTruthy()
    expect(screen.getByText("orders.returns.returnReceivedInfo")).toBeTruthy()
    expect(screen.getByText("orders.exchanges.outboundItemAdded")).toBeTruthy()
    expect(screen.getByText("orders.claims.outboundItemAdded")).toBeTruthy()
  })

  it("leaves the plugin's cards to say them, but for a claim's", () => {
    show(line({ shipped_quantity: 2 }), { reversalsShown: true })

    expect(screen.queryByText("orders.returns.returnRequestedInfo")).toBeNull()
    expect(screen.queryByText("orders.exchanges.outboundItemAdded")).toBeNull()
    expect(screen.getByText("orders.returns.returnReceivedInfo")).toBeTruthy()
    expect(screen.getByText("orders.claims.outboundItemAdded")).toBeTruthy()
  })
})
