import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

import { orderBuckets, orderStats } from "../order-stats"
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
