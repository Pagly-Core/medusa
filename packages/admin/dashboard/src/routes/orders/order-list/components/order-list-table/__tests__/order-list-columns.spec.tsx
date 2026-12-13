// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { useOrderListColumns } from "../order-list-columns"

/**
 * Pagly: a plugin's columns (the delivery day) sit with the order's own,
 * before the total, which stays last.
 */
const Delivery = () => null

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
})
