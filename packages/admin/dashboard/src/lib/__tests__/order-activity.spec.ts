import { afterEach, describe, expect, it } from "vitest"

import { ORDER_ACTIVITY_KEY, pluginOrderActivity } from "../order-activity"

/**
 * Pagly: the order's Actividad draws the `update_order` changes Medusa
 * knows (addresses, email). @pagly/storefront records its own (an order's
 * delivery day moved) and registers how to draw each of its types; any
 * other type stays out of the timeline, as before.
 */
const Moved = () => null

const change = (type: string, extra: Record<string, unknown> = {}) =>
  ({
    id: `ordch_${type}`,
    change_type: "update_order",
    status: "confirmed",
    created_at: "2026-12-13T10:00:00.000Z",
    created_by: "user_1",
    actions: [{ details: { type, old: { date: "2026-12-16" }, new: { date: "2026-12-18" } } }],
    ...extra,
  }) as any

afterEach(() => {
  delete (globalThis as Record<string, unknown>)[ORDER_ACTIVITY_KEY]
})

describe("the plugin's entries in an order's Actividad", () => {
  it("are none while no plugin registers a type", () => {
    expect(pluginOrderActivity([change("delivery_slot")])).toEqual([])
  })

  it("draw each change of a registered type with its title, before and after, when and by whom", () => {
    ;(globalThis as Record<string, unknown>)[ORDER_ACTIVITY_KEY] = { delivery_slot: Moved }
    expect(pluginOrderActivity([change("delivery_slot")])).toEqual([
      {
        id: "ordch_delivery_slot",
        Title: Moved,
        previous: { date: "2026-12-16" },
        next: { date: "2026-12-18" },
        created_at: "2026-12-13T10:00:00.000Z",
        created_by: "user_1",
      },
    ])
  })

  it("leave out Medusa's own types and any type no one registered, even if a plugin names one of Medusa's", () => {
    ;(globalThis as Record<string, unknown>)[ORDER_ACTIVITY_KEY] = { delivery_slot: Moved, email: Moved }
    expect(
      pluginOrderActivity([
        change("metadata"),
        change("locale"),
        change("email"),
        change("shipping_address"),
        change("delivery_slot", { change_type: "edit" }),
      ])
    ).toEqual([])
  })

  it("leave out a change that never took effect: pending, declined or canceled", () => {
    ;(globalThis as Record<string, unknown>)[ORDER_ACTIVITY_KEY] = { delivery_slot: Moved }
    expect(
      pluginOrderActivity([
        change("delivery_slot", { status: "pending" }),
        change("delivery_slot", { status: "declined" }),
        change("delivery_slot", { status: "canceled" }),
      ])
    ).toEqual([])
  })
})
