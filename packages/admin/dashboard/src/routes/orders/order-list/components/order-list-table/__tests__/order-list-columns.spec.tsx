// @vitest-environment jsdom
import { render, renderHook, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// The app's i18n hands one `t` for the life of the page; so does this.
vi.mock("react-i18next", () => {
  const t = (key: string) => key
  const i18n = { language: "es" }
  return { useTranslation: () => ({ t, i18n }) }
})

import { useOrderListColumns, useOrderListSorts } from "../order-list-columns"

/**
 * Pagly: a plugin's columns (the delivery day) sit with the order's own,
 * before the total, which stays last.
 */
const Delivery = () => null

describe("the order list's sorts", () => {
  // Pagly: orders come from the store, Mercado Libre and other connectors;
  // sorting by channel groups each one's orders together.
  it("sort by number, the dates, and the sales channel the order came from", () => {
    const { result } = renderHook(() => useOrderListSorts())
    expect(result.current).toEqual([
      { key: "display_id", label: "orders.fields.displayId" },
      { key: "created_at", label: "fields.createdAt" },
      { key: "updated_at", label: "fields.updatedAt" },
      { key: "sales_channel_id", label: "fields.salesChannel" },
    ])
  })
})

describe("the order list's columns", () => {
  it("are core's alone without a plugin's", () => {
    const { result } = renderHook(() => useOrderListColumns(null))
    expect(result.current.map((column) => column.id)).toEqual([
      "order",
      "customer",
      "sales_channel",
      "payment_status",
      "fulfillment_status",
      "total",
    ])
  })

  it("say of a canceled order that it is canceled, not that it is still to prepare", () => {
    const { result } = renderHook(() => useOrderListColumns(null))
    const cell = result.current.find((column) => column.id === "fulfillment_status")!.cell as (context: unknown) => JSX.Element
    const { container } = render(cell({ row: { original: { status: "canceled", fulfillment_status: "not_fulfilled" } } }))
    expect(container.textContent).toBe("orders.status.canceled")
  })

  it("say nothing of preparing one whose money all went back before it was, and do once some of it was", () => {
    const { result } = renderHook(() => useOrderListColumns(null))
    const cell = result.current.find((column) => column.id === "fulfillment_status")!.cell as (context: unknown) => JSX.Element
    const said = (over: Record<string, unknown>) => {
      const refunded = { status: "pending", currency_code: "uyu", fulfillment_status: "not_fulfilled", payment_collections: [{ captured_amount: 1000, refunded_amount: 1000 }], ...over }
      return render(cell({ row: { original: refunded } })).container.textContent
    }
    expect(said({})).toBe("-")
    expect(said({ payment_collections: [{ captured_amount: 1000, refunded_amount: 400 }] })).toBe("orders.fulfillment.status.notFulfilled")
    // The gift card that paid the rest was not given back.
    expect(said({ credit_lines: [{ amount: 500, reference: "gift-card" }] })).toBe("orders.fulfillment.status.notFulfilled")
    expect(said({ fulfillment_status: "partially_fulfilled" })).toBe("orders.fulfillment.status.partiallyFulfilled")
  })

  it("take a plugin's before the total, headed by its own words", () => {
    const { result } = renderHook(() =>
      useOrderListColumns(null, [{ id: "delivery", header: "Entrega", Cell: Delivery }])
    )
    expect(result.current.map((column) => column.id)).toEqual([
      "order",
      "customer",
      "sales_channel",
      "payment_status",
      "fulfillment_status",
      "delivery",
      "total",
    ])
    const header = result.current.find((column) => column.id === "delivery")!.header as () => string
    expect(header()).toBe("Entrega")
  })

  it("stay the same columns when a plugin hands new arrays of the same columns each render", () => {
    const { result, rerender } = renderHook(({ cell }) => useOrderListColumns(null, [{ id: "delivery", header: "Entrega", Cell: cell }]), {
      initialProps: { cell: Delivery as (props: { order: unknown }) => JSX.Element | null },
    })
    const first = result.current
    rerender({ cell: Delivery })
    expect(result.current).toBe(first)

    // A new Cell is still the one drawn.
    rerender({ cell: () => <span>mañana</span> })
    const cell = result.current.find((column) => column.id === "delivery")!.cell as (context: unknown) => JSX.Element
    render(cell({ row: { original: { id: "order_1" } } }))
    expect(screen.getByText("mañana")).toBeTruthy()
  })
})
