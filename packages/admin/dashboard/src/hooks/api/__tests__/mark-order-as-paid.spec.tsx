// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { queryClient } from "../../../lib/query-client"
import { ordersQueryKeys } from "../orders"
import {
  useMarkOrderAsPaid,
  useMarkPaymentCollectionAsPaid,
} from "../payment-collections"

const retrieve = vi.hoisted(() => vi.fn())
const create = vi.hoisted(() => vi.fn())
const markAsPaid = vi.hoisted(() => vi.fn())

vi.mock("../../../lib/client", () => ({
  sdk: {
    admin: {
      order: { retrieve },
      paymentCollection: { create, markAsPaid },
    },
  },
}))

vi.mock("../../../lib/query-client", async () => {
  const { QueryClient } = await import("@tanstack/react-query")
  return { queryClient: new QueryClient() }
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

const ORDERS = ordersQueryKeys.list({ limit: 300 })
const ORDER = ordersQueryKeys.detail("order_1")
const PREVIEW = ordersQueryKeys.preview("order_1")
const isStale = (key: readonly unknown[]) =>
  queryClient.getQueryState(key)?.isInvalidated

const stored = (order: Record<string, unknown>) =>
  retrieve.mockResolvedValue({
    order: { id: "order_1", currency_code: "uyu", ...order },
  })

beforeEach(() => {
  queryClient.clear()
  queryClient.setQueryData(ORDERS, {})
  queryClient.setQueryData(ORDER, {})
  queryClient.setQueryData(PREVIEW, {})
  retrieve.mockReset()
  create.mockReset().mockResolvedValue({ payment_collection: { id: "paycol_new" } })
  markAsPaid.mockReset().mockResolvedValue({ payment_collection: {} })
})

describe("useMarkOrderAsPaid", () => {
  /** The merchant confirms the amount the page shows. */
  const press = async (shown = 1290) => {
    const { result } = renderHook(() => useMarkOrderAsPaid("order_1"), {
      wrapper,
    })
    let answer: unknown
    await act(async () => {
      answer = await result.current.mutateAsync(shown).catch((error) => error)
    })
    return answer
  }

  it("makes the payment collection for what the order owes now and marks it as paid", async () => {
    stored({ summary: { pending_difference: 1290 }, payment_collections: [] })

    await press()

    expect(create).toHaveBeenCalledExactlyOnceWith({
      order_id: "order_1",
      amount: 1290,
    })
    expect(markAsPaid).toHaveBeenCalledExactlyOnceWith("paycol_new", {
      order_id: "order_1",
    })
    expect(isStale(ORDER)).toBe(true)
    expect(isStale(ORDERS)).toBe(true)
    // The return, claim and exchange forms read what is owed from it.
    expect(isStale(PREVIEW)).toBe(true)
  })

  it("uses the payment collection made since the page was read", async () => {
    stored({
      summary: { pending_difference: 1290 },
      payment_collections: [
        { id: "paycol_1", status: "not_paid", amount: 1290 },
      ],
    })

    await press()

    expect(create).not.toHaveBeenCalled()
    expect(markAsPaid).toHaveBeenCalledExactlyOnceWith("paycol_1", {
      order_id: "order_1",
    })
  })

  it.each([
    [
      "the order was paid since the page was read",
      {
        summary: { pending_difference: 0 },
        payment_collections: [{ id: "paycol_1", status: "completed" }],
      },
    ],
    [
      "it was paid and given back, though it counts as pending",
      {
        summary: { pending_difference: 1290 },
        payment_collections: [{ id: "paycol_1", status: "completed" }],
      },
    ],
    [
      "the customer is paying",
      {
        summary: { pending_difference: 1290 },
        payment_collections: [{ id: "paycol_1", status: "awaiting" }],
      },
    ],
  ])("records nothing when %s, and reads the order again", async (_, order) => {
    stored(order)

    expect(await press()).toBeNull()

    expect(create).not.toHaveBeenCalled()
    expect(markAsPaid).not.toHaveBeenCalled()
    expect(isStale(ORDER)).toBe(true)
  })

  it.each([
    ["what is pending", []],
    [
      "its payment collection",
      [{ id: "paycol_1", status: "not_paid", amount: 2580 }],
    ],
  ])(
    "records nothing when it owes another amount now, and says which: %s",
    async (_, payment_collections) => {
      stored({ summary: { pending_difference: 2580 }, payment_collections })

      expect(await press()).toEqual({ changedTo: 2580 })

      expect(create).not.toHaveBeenCalled()
      expect(markAsPaid).not.toHaveBeenCalled()
      expect(isStale(ORDER)).toBe(true)
    }
  )

  it.each([0, -1290, 0.004])(
    "records nothing when what is pending is %s, even if that is what was confirmed",
    async (pending_difference) => {
      stored({ summary: { pending_difference }, payment_collections: [] })

      expect(await press(pending_difference)).toBeNull()

      expect(create).not.toHaveBeenCalled()
      expect(markAsPaid).not.toHaveBeenCalled()
    }
  )

  it("uses one a card form was opened for, which is awaiting", async () => {
    stored({
      summary: { pending_difference: 1290 },
      payment_collections: [
        { id: "paycol_form", status: "awaiting", amount: 1290 },
      ],
    })

    await press()

    expect(create).not.toHaveBeenCalled()
    expect(markAsPaid.mock.calls[0][0]).toBe("paycol_form")
  })

  it("reads the order again when marking fails, so the next press uses the collection it made", async () => {
    stored({ summary: { pending_difference: 1290 }, payment_collections: [] })
    markAsPaid.mockRejectedValue(new Error("no network"))

    await press()

    expect(create).toHaveBeenCalledTimes(1)
    expect(isStale(ORDER)).toBe(true)
  })
})

describe("useMarkPaymentCollectionAsPaid", () => {
  it("refreshes the orders list too, so it stops saying the order is unpaid", async () => {
    const { result } = renderHook(
      () => useMarkPaymentCollectionAsPaid("order_1", "paycol_1"),
      { wrapper }
    )

    await act(async () => {
      await result.current.mutateAsync({ order_id: "order_1" })
    })

    expect(isStale(ORDER)).toBe(true)
    expect(isStale(ORDERS)).toBe(true)
  })
})
