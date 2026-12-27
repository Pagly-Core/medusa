// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { makeOrder, orderItem } from "../../../__fixtures__/order"
import { OrderSummarySection } from "../order-summary-section"

const read = vi.hoisted(() => ({
  returns: [] as any[],
  count: undefined as number | undefined,
  queries: [] as unknown[],
}))

vi.mock("../../../../../../lib/client", () => ({
  sdk: { client: { fetch: async () => ({ labels: [] }) } },
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { count?: number }) =>
      values?.count === undefined
        ? key
        : `${key}_${values.count === 1 ? "one" : "other"}`,
    i18n: { language: "es" },
  }),
}))
vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getWidgets: () => [] }),
}))
vi.mock("../../../../../../hooks/api/reservations", () => ({
  useReservationItems: () => ({ reservations: [] }),
}))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrder: () => ({ mutateAsync: vi.fn() }),
  useOrderPreview: () => ({}),
}))
vi.mock("../../../../../../hooks/api/returns", () => ({
  useReturns: (query: Record<string, unknown>) => {
    if (!query.status) {
      read.queries.push(query)
    }
    return {
      returns: read.returns,
      count: read.count ?? read.returns.length,
    }
  },
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useClaims: () => ({ claims: [] }),
}))
vi.mock("../../../../../../hooks/api/exchanges", () => ({
  useExchanges: () => ({ exchanges: [] }),
}))
vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({ getRelativeDate: () => "", getFullDate: () => "" }),
}))
vi.mock("../return-info-popover", () => ({ default: () => null }))

const back = (over: Record<string, unknown> = {}, item: Record<string, unknown> = {}) => ({
  id: "ret_1",
  exchange_id: "exch_1",
  status: "requested",
  canceled_at: null,
  items: [
    {
      item_id: "item_red",
      quantity: 1,
      received_quantity: 0,
      damaged_quantity: 0,
      ...item,
    },
  ],
  ...over,
})

/** Two red mugs of 890 (one for a green one), paid 1780: the order counts 2670 until the red one is back. */
const orderWith = (detail: Record<string, unknown> = {}, total = 1780, quantity = 2) =>
  makeOrder({
    total: 890 + total,
    items: [
      orderItem("item_red", {
        quantity,
        unit_price: 890,
        total,
        detail: {
          return_requested_quantity: 1,
          return_dismissed_quantity: 0,
          ...detail,
        },
      }),
      orderItem("item_green", { quantity: 1, unit_price: 890, total: 890 }),
    ],
  })

const show = (order: any) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TooltipProvider>
          <OrderSummarySection order={order} plugins={[]} />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

const ONE = "orders.summary.exchanged_one"
const MANY = "orders.summary.exchanged_other"
const amount = (label = ONE) =>
  screen
    .queryByText(label)
    ?.parentElement?.textContent?.replace(label, "")
    .replace(/[^\d.,−-]/g, "")

beforeEach(() => {
  Object.assign(read, { returns: [], count: undefined, queries: [] })
})
afterEach(cleanup)

describe("an order while an exchange is on its way", () => {
  it("says how much of its total comes back, right after it", () => {
    read.returns = [back()]
    show(orderWith())

    expect(amount()).toMatch(/^[−-]890/)
    const total = screen.getByText("orders.summary.total")
    expect(
      total.compareDocumentPosition(screen.getByText(ONE)) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it("counts the units still to come, at what the customer paid for them", () => {
    // Four at 801 after a discount. Two are in, one of them damaged: the return counts it as received too.
    read.returns = [
      back({ status: "partially_received" }, { quantity: 4, received_quantity: 2, damaged_quantity: 1 }),
    ]
    show(
      orderWith(
        {
          return_requested_quantity: 2,
          return_received_quantity: 1,
          return_dismissed_quantity: 1,
        },
        1602,
        4
      )
    )

    expect(amount()).toMatch(/^[−-]1[.,]?602/)
  })

  it("adds up several exchanges, and says there are several", () => {
    read.returns = [back(), back({ id: "ret_2", exchange_id: "exch_2" })]
    show(orderWith({ return_requested_quantity: 2 }))

    expect(amount(MANY)).toMatch(/^[−-]1[.,]?780/)
    expect(amount()).toBeUndefined()
  })

  it("never says more than the order still waits for", () => {
    read.returns = [back({}, { quantity: 2 })]
    show(orderWith({ return_requested_quantity: 1 }))

    expect(amount()).toMatch(/^[−-]890/)
  })

  it.each([
    ["a return that isn't an exchange", back({ exchange_id: null }), {}],
    ["one that arrived", back({ status: "received" }, { received_quantity: 1 }), { return_requested_quantity: 0, return_received_quantity: 1 }],
    ["one that was canceled", back({ status: "canceled", canceled_at: "2026-12-24T10:00:00.000Z" }), { return_requested_quantity: 0 }],
    ["one still being written", back({ status: "open" }), { return_requested_quantity: 0 }],
  ])("says nothing of %s", (_, one, detail) => {
    read.returns = [one]
    show(orderWith(detail as Record<string, unknown>))

    expect(amount()).toBeUndefined()
    expect(amount(MANY)).toBeUndefined()
  })

  // Review of #209: with the status unread, these units would be the exchange's.
  it.each([
    ["canceled", { status: "canceled", canceled_at: "2026-12-24T10:00:00.000Z" }],
    ["still being written", { status: "open" }],
  ])("doesn't take a plain return's units for those of an exchange %s", (_, over) => {
    read.returns = [back(over), back({ id: "ret_2", exchange_id: null })]
    show(orderWith())

    expect(amount()).toBeUndefined()
  })

  it("says nothing when it hasn't read every return of the order", () => {
    read.returns = [back()]
    read.count = 101
    show(orderWith({ return_requested_quantity: 2 }))

    expect(amount()).toBeUndefined()
  })

  it("reads the returns once, with the products' list, and more than a page of them", () => {
    read.returns = [back()]
    show(orderWith())

    expect(new Set(read.queries.map((query) => JSON.stringify(query))).size).toBe(1)
    expect(read.queries[0]).toMatchObject({ order_id: "order_1", limit: 100 })
  })

  it("goes after the taxes the total includes", () => {
    read.returns = [back()]
    show(orderWith())

    expect(
      screen.getByText("orders.summary.taxIncluded").compareDocumentPosition(screen.getByText(ONE)) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it("says nothing on a canceled order", () => {
    read.returns = [back()]
    show({ ...orderWith(), status: "canceled" })

    expect(amount()).toBeUndefined()
  })
})
