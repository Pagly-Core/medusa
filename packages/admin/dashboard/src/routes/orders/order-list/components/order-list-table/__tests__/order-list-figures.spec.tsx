// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const read = vi.hoisted(() => ({
  orders: [] as Record<string, unknown>[],
  soldIn: undefined as
    | { currency_code: string; is_default: boolean }[]
    | undefined,
}))

vi.mock("i18next", () => ({
  default: { language: "es", resolvedLanguage: "es" },
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values && "amount" in values ? `${key} ${values.amount}` : key,
    i18n: { language: "es" },
  }),
}))
vi.mock("react-router-dom", () => ({
  Link: () => null,
  Outlet: () => null,
  useSearchParams: () => [new URLSearchParams()],
}))
vi.mock("../../../../../../components/table/data-table/data-table", () => ({
  _DataTable: () => null,
}))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useOrders: () => ({
    orders: read.orders,
    count: read.orders.length,
    isPending: false,
  }),
}))
vi.mock("../../../../../../hooks/api/store", () => ({
  useStore: () => ({
    store: read.soldIn && { supported_currencies: read.soldIn },
  }),
}))
vi.mock("../../../../../../hooks/table/query/use-order-table-query", () => ({
  useOrderTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("../../../../../../hooks/table/filters", () => ({
  useOrderTableFilters: () => [],
}))
vi.mock("../../../../../../hooks/use-data-table", () => ({
  useDataTable: () => ({ table: {} }),
}))
vi.mock("../order-list-columns", () => ({
  useOrderListColumns: () => [],
  useOrderListSorts: () => [],
}))

import { OrderListTable } from "../order-list-table"

let id = 0
const order = (
  currency_code: string,
  total: number,
  over: Record<string, unknown> = {}
) => ({
  id: `order_${id++}`,
  created_at: new Date(),
  total,
  currency_code,
  status: "pending",
  payment_status: "captured",
  fulfillment_status: "not_fulfilled",
  ...over,
})

const PESOS = [
  { currency_code: "usd", is_default: false },
  { currency_code: "uyu", is_default: true },
]

/** What a card says under its number, with plain spaces. */
const said = (card: "todayHint" | "unpaidHint") =>
  screen
    .getByText((text) => text.startsWith(`orders.list.stats.${card} `))
    .textContent!.replace(`orders.list.stats.${card} `, "")
    .replace(/\u00a0/g, " ")

const show = (...orders: Record<string, unknown>[]) => {
  read.orders = orders
  render(<OrderListTable />)
}

beforeEach(() => {
  read.soldIn = PESOS
})
afterEach(cleanup)

describe("the money over the order list", () => {
  it("says today's sales in each currency apart, the store's first", () => {
    show(order("usd", 70.75), order("uyu", 1000), order("uyu", 98.5))

    expect(said("todayHint")).toBe("$ 1.098,50 · USD 70,75")
  })

  it("says what is left to collect the same way", () => {
    show(
      order("uyu", 14397, { payment_status: "not_paid" }),
      order("usd", 1503, { payment_status: "not_paid" }),
      order("uyu", 500)
    )

    expect(said("unpaidHint")).toBe("$ 14.397 · USD 1.503")
  })

  it("names the currency of sales that are all in another than the store's", () => {
    show(order("usd", 1503))

    expect(said("todayHint")).toBe("USD 1.503")
  })

  it("reads as always in a store with one currency", () => {
    show(order("uyu", 1000), order("uyu", 98.5))

    expect(said("todayHint")).toBe("$ 1.098,50")
    expect(said("unpaidHint")).toBe("$ 0")
  })

  it("says nothing was sold in the store's currency, whatever the last order's", () => {
    show(order("usd", 1503, { created_at: new Date(2020, 0, 1) }))

    expect(said("todayHint")).toBe("$ 0")
  })
})
