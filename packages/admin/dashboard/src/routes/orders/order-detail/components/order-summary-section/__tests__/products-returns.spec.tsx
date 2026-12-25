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

const openMenu = async (order: any) => {
  show(order)
  await userEvent.click(screen.getByRole("button"))
}

const entry = (name: RegExp) => screen.getByRole("menuitem", { name })
const isOff = (name: RegExp) =>
  entry(name).getAttribute("aria-disabled") === "true"

const CREATE = /orders\.reversal\.create/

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

describe("the products' menu", () => {
  it("offers no return of units a claim left with the customer", async () => {
    read.claims = [
      {
        id: "claim_1",
        claim_items: [{ item_id: "item_mug", quantity: 1 }],
        additional_items: [],
      },
    ]
    await openMenu(line({ shipped_quantity: 2, return_received_quantity: 1 }))

    expect(isOff(/orders\.returns\.create/)).toBe(true)
    expect(isOff(/orders\.claims\.create/)).toBe(true)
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
    await openMenu(line({ shipped_quantity: 2, return_received_quantity: 1 }))

    expect(isOff(/orders\.returns\.create/)).toBe(false)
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
    await openMenu(line({ shipped_quantity: 2, delivered_quantity: 2 }))

    expect(isOff(/orders\.returns\.create/)).toBe(false)
    expect(
      screen.queryByText(/returnRequestedInfo|returnReceivedInfo/)
    ).toBeNull()
  })

  it("has core's own return, exchange and claim while no plugin fills order.reversal", async () => {
    await openMenu(line({ shipped_quantity: 2, delivered_quantity: 2 }))

    expect(screen.queryByRole("menuitem", { name: CREATE })).toBeNull()
    expect(entry(/orders\.returns\.create/).getAttribute("href")).toBe(
      "/orders/order_1/returns"
    )
    expect(entry(/orders\.exchanges\.create/)).toBeTruthy()
    expect(entry(/orders\.claims\.create/)).toBeTruthy()
  })

  describe("with a plugin in order.reversal", () => {
    beforeEach(() => {
      zones.current = { "order.reversal": [() => null] }
    })

    it("offers Return or exchange in place of Create return, and leaves the other two", async () => {
      await openMenu(line({ shipped_quantity: 2, delivered_quantity: 2 }))

      expect(
        screen.queryByRole("menuitem", { name: /orders\.returns\.create/ })
      ).toBeNull()
      expect(entry(CREATE).getAttribute("href")).toBe(
        "/orders/order_1/reversal"
      )
      expect(isOff(CREATE)).toBe(false)
      expect(entry(/orders\.exchanges\.create/).getAttribute("href")).toBe(
        "/orders/order_1/exchanges"
      )
      expect(entry(/orders\.claims\.create/)).toBeTruthy()
    })

    it("offers it as soon as something was sent, delivered or not", async () => {
      await openMenu(line({ shipped_quantity: 1 }))

      expect(isOff(CREATE)).toBe(false)
    })

    it("offers it with a change half made: the plugin's screen says what is in the way", async () => {
      read.preview = {
        order_change: { id: "ordch_1", change_type: "edit", status: "pending" },
      }
      await openMenu(line({ shipped_quantity: 2 }))

      expect(isOff(CREATE)).toBe(false)
    })

    it.each([
      ["nothing was sent", { fulfilled_quantity: 2 }, {}, "nothingSent"],
      [
        "everything is back or on its way",
        {
          shipped_quantity: 2,
          return_received_quantity: 1,
          return_requested_quantity: 1,
        },
        {},
        "nothingLeft",
      ],
      [
        "the order is canceled",
        { shipped_quantity: 2 },
        { status: "canceled" },
        "orderCanceled",
      ],
    ])("is off when %s, and says so", async (_, detail, over, why) => {
      await openMenu({ ...line(detail), ...over })

      expect(isOff(CREATE)).toBe(true)
      // In words on the entry itself: a phone has no hover.
      expect(entry(CREATE).textContent).toContain(`orders.reversal.${why}`)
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
