import { afterEach, describe, expect, it } from "vitest"

import { ORDER_LIST_HOOK_KEY, narrowedIds, orderListError, useOrderListExtension } from "../order-list-extension"

/**
 * Pagly: @pagly/storefront adds its own columns and filters to Pedidos (the
 * delivery day, "Entrega: hoy") through a hook it registers on globalThis.
 * Its filters can only narrow by order id, the one filter the orders API
 * has for them, so the list sends the tab's ids and the filter's together.
 */
afterEach(() => {
  delete (globalThis as Record<string, unknown>)[ORDER_LIST_HOOK_KEY]
})

describe("the order list's plugin hook", () => {
  it("adds nothing while no plugin registers one", () => {
    expect(useOrderListExtension(new URLSearchParams("delivery=today"))).toEqual({})
  })

  it("answers what the plugin's hook answers for the page's address", () => {
    ;(globalThis as Record<string, unknown>)[ORDER_LIST_HOOK_KEY] = (params: URLSearchParams) => ({
      fields: "metadata",
      ids: params.get("delivery") === "today" ? ["order_1"] : undefined,
    })
    expect(useOrderListExtension(new URLSearchParams("delivery=today"))).toEqual({ fields: "metadata", ids: ["order_1"] })
    expect(useOrderListExtension(new URLSearchParams(""))).toEqual({ fields: "metadata", ids: undefined })
  })
})

describe("the ids the list asks for", () => {
  it("are the tab's while no plugin filter is set", () => {
    expect(narrowedIds(undefined, undefined)).toBeUndefined()
    expect(narrowedIds(["order_1", "order_2"], undefined)).toEqual(["order_1", "order_2"])
  })

  it("wait while the plugin's ids load, never the whole list", () => {
    expect(narrowedIds(undefined, null)).toBeNull()
    expect(narrowedIds(["order_1"], null)).toBeNull()
  })

  it("are the filter's ids on the All tab, and those also in the tab elsewhere", () => {
    expect(narrowedIds(undefined, ["order_1", "order_3"])).toEqual(["order_1", "order_3"])
    expect(narrowedIds(["order_1", "order_2"], ["order_1", "order_3"])).toEqual(["order_1"])
  })

  it("match no order when the filter or the meeting of both finds none", () => {
    expect(narrowedIds(undefined, [])).toEqual(["none"])
    expect(narrowedIds(["order_2"], ["order_1"])).toEqual(["none"])
    expect(narrowedIds(["none"], ["order_1"])).toEqual(["none"])
  })
})

describe("the list's error", () => {
  it("is the orders' own when their request fails", () => {
    const failed = new Error("orders")
    expect(orderListError({ isError: true, error: failed }, {})).toBe(failed)
  })

  it("is the plugin's when its ids can't be read, so a filter never spins forever or shows every order", () => {
    const failed = new Error("ids")
    expect(orderListError({ isError: false, error: null }, { ids: null, error: failed })).toBe(failed)
  })

  it("is none while both answer", () => {
    expect(orderListError({ isError: false, error: null }, { ids: [] })).toBeNull()
  })
})
