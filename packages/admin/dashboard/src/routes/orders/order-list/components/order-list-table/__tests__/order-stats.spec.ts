import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

const read = vi.hoisted(() => ({ orders: [] as unknown[], count: 0 }))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useOrders: () => ({ orders: read.orders, count: read.count || read.orders.length, isPending: false }),
}))

import { orderBuckets, orderStats, useOrderStats } from "../order-stats"
import { orderWhen } from "../order-list-columns"

const NOW = new Date(2026, 11, 1, 18, 0)
const order = (over: Record<string, unknown>) => ({
  id: "order_x",
  created_at: new Date(2026, 11, 1, 16, 27),
  total: 1005,
  currency_code: "uyu",
  status: "pending",
  payment_status: "captured",
  fulfillment_status: "not_fulfilled",
  customer_id: "cus_1",
  email: "rocio@pagly.com",
  ...over,
})

describe("the orders the store says are left to do", () => {
  const left = (prepare: string[], waiting_for_payment: string[]) => ({
    prepare,
    waiting_for_payment,
  })
  const link = order({ id: "order_link", payment_status: "not_paid", total: 3873 })

  it("are the ones to prepare, and one held until it is paid is no sale yet", () => {
    const stats = orderStats(
      [order({ id: "order_paid" }), link],
      NOW,
      left(["order_paid"], ["order_link"])
    )

    expect(stats.ids.prepare).toEqual(["order_paid"])
    expect(stats.counts).toMatchObject({ all: 2, prepare: 1, unpaid: 1 })
    expect(stats.today).toBe(1)
    expect(JSON.stringify(stats.todaySales)).toContain("1005")
    expect(JSON.stringify(stats.todaySales)).not.toContain("4878")
    // It is still owed.
    expect(JSON.stringify(stats.toCollect)).toContain("3873")
  })

  it("aren't asked for where no figures are shown: the configurable table, and a store with too many orders", () => {
    const hooks = globalThis as Record<string, unknown>
    const asked = vi.fn((_enabled: boolean) => left([], []))
    hooks.__paglyUseOpenOrders = asked
    read.orders = [link]
    try {
      useOrderStats()
      useOrderStats({ enabled: false })
      read.count = 301
      expect(useOrderStats()).toBeNull()
      expect(asked.mock.calls).toEqual([[true], [false], [false]])
    } finally {
      read.count = 0
      delete hooks.__paglyUseOpenOrders
    }
  })

  it("are waited for while they load, and counted here with no plugin to say them", () => {
    const hooks = globalThis as Record<string, unknown>
    read.orders = [{ ...link, created_at: new Date() }]
    try {
      hooks.__paglyUseOpenOrders = () => null
      expect(useOrderStats()).toBeNull()
      hooks.__paglyUseOpenOrders = () => left([], ["order_link"])
      expect(useOrderStats()).toMatchObject({ today: 0, counts: { prepare: 0 } })
      hooks.__paglyUseOpenOrders = () => undefined
      expect(useOrderStats()).toMatchObject({ today: 1, counts: { prepare: 1 } })
      delete hooks.__paglyUseOpenOrders
      expect(useOrderStats()).toMatchObject({ today: 1, counts: { prepare: 1 } })
    } finally {
      delete hooks.__paglyUseOpenOrders
    }
  })
})

describe("order tabs and figures", () => {
  it("puts an unfulfilled order in Por preparar whether paid or not, and an unpaid one in Pendientes de pago", () => {
    expect(orderBuckets(order({}))).toEqual(["all", "prepare"])
    expect(orderBuckets(order({ payment_status: "not_paid" }))).toEqual([
      "all",
      "prepare",
      "unpaid",
    ])
    expect(orderBuckets(order({ fulfillment_status: "shipped" }))).toEqual([
      "all",
      "shipped",
    ])
    expect(orderBuckets(order({ status: "canceled", payment_status: "not_paid" }))).toEqual(["all"])
  })

  it("asks nobody to prepare an order whose money all went back", () => {
    const refunded = (over: Record<string, unknown>) =>
      orderBuckets(
        order({
          payment_status: "refunded",
          payment_collections: [{ captured_amount: 1000, refunded_amount: 1000 }],
          ...over,
        })
      )

    expect(refunded({})).toEqual(["all"])
    // A gift card paid part of it, and that part didn't go back.
    expect(
      refunded({ credit_lines: [{ reference: "gift-card", amount: 200 }] })
    ).toEqual(["all", "prepare"])
    // Nor did all of what was charged.
    expect(
      refunded({
        payment_status: "partially_refunded",
        payment_collections: [{ captured_amount: 1000, refunded_amount: 400 }],
      })
    ).toEqual(["all", "prepare"])
    // The rest went back as store credit.
    expect(
      refunded({
        payment_status: "partially_refunded",
        payment_collections: [{ captured_amount: 1000, refunded_amount: 400 }],
        credit_lines: [{ reference: "refund", amount: -600 }],
      })
    ).toEqual(["all"])
    // Free, with nothing to give back.
    expect(refunded({ payment_collections: [] })).toEqual(["all", "prepare"])
  })

  it("adds up today's orders and sales, what's left to collect and what shipped today", () => {
    const stats = orderStats(
      [
        order({ id: "o2" }),
        order({ id: "o1", payment_status: "not_paid", total: 2905 }),
        order({
          id: "o0",
          created_at: new Date(2026, 10, 28),
          fulfillment_status: "shipped",
          fulfillments: [{ shipped_at: new Date(2026, 11, 1, 10) }],
          customer_id: "cus_2",
        }),
      ],
      NOW
    )
    expect(stats.today).toBe(2)
    expect(stats.todaySales).toEqual({ uyu: 3910 })
    expect(stats.toCollect).toEqual({ uyu: 2905 })
    expect(stats.shippedToday).toBe(1)
    expect(stats.trackedToday).toBe(0)
    expect(stats.counts).toEqual({ all: 3, prepare: 2, unpaid: 1, shipped: 1 })
    expect(stats.perCustomer.get("cus_1")).toBe(2)
    expect(stats.currency).toBe("uyu")
  })

  it("never adds an amount in one currency to one in another", () => {
    const stats = orderStats(
      [
        order({ id: "usd", currency_code: "usd", total: 50 }),
        order({ id: "uyu", payment_status: "not_paid", total: 2905 }),
        order({
          id: "usd_2",
          currency_code: "usd",
          payment_status: "not_paid",
          total: 20.75,
        }),
      ],
      NOW
    )

    expect(stats.todaySales).toEqual({ uyu: 2905, usd: 70.75 })
    expect(stats.toCollect).toEqual({ uyu: 2905, usd: 20.75 })
  })

  it("counts today's shipments that carry a tracking number", () => {
    const stats = orderStats(
      [
        order({
          id: "a",
          fulfillment_status: "shipped",
          fulfillments: [{ shipped_at: new Date(2026, 11, 1, 9), labels: [{ tracking_number: "UY123" }] }],
        }),
        order({ id: "b", fulfillment_status: "shipped", fulfillments: [{ shipped_at: new Date(2026, 11, 1, 9), labels: [] }] }),
      ],
      NOW
    )
    expect(stats.shippedToday).toBe(2)
    expect(stats.trackedToday).toBe(1)
  })

  it("leaves canceled orders out of the figures", () => {
    const stats = orderStats([order({ status: "canceled", payment_status: "not_paid" })], NOW)
    expect(stats.today).toBe(0)
    expect(stats.toCollect).toEqual({})
  })
})

describe("orderWhen", () => {
  const t = (key: string, o?: Record<string, unknown>) => `${key}:${o?.time}`
  it("says today and yesterday with the time, and the date before that", () => {
    expect(orderWhen(new Date(2026, 11, 1, 16, 27), t, "es-UY", NOW)).toMatch(/^orders\.list\.today:16:27/)
    expect(orderWhen(new Date(2026, 10, 30, 9, 5), t, "es-UY", NOW)).toMatch(/^orders\.list\.yesterday:/)
    expect(orderWhen(new Date(2026, 10, 20), t, "es-UY", NOW)).not.toMatch(/orders\.list/)
    expect(orderWhen(new Date(2026, 10, 20), t, "es-UY", NOW)).not.toMatch(/2026/)
    expect(orderWhen(new Date(2025, 10, 20), t, "es-UY", NOW)).toMatch(/2025/)
  })
})

describe("one whose money all went back", () => {
  // Core writes a line under the refund's name when the store named a refund's reason so: it gave nothing.
  it("is told whatever the store called the reason of its refund, and not once a refund was undone", () => {
    const refunded = (over: Partial<Parameters<typeof orderStats>[0][number]>) =>
      orderStats([order({ payment_collections: [{ captured_amount: 1000, refunded_amount: 1000 }], ...over })], NOW).counts.prepare

    expect(refunded({ credit_lines: [{ amount: 1000, reference: "refund", reference_id: "refund_1" }] })).toBe(0)
    expect(
      refunded({
        payment_collections: [{ captured_amount: 1000, refunded_amount: 0 }],
        credit_lines: [
          { amount: -1000, reference: "refund", reference_id: "return_1" },
          { amount: 1000, reference: "refund", reference_id: "return_1:undone" },
        ],
      })
    ).toBe(1)
  })
})
