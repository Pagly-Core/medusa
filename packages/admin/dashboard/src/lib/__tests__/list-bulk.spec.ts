import { afterEach, describe, expect, it } from "vitest"

import { LIST_BULK_KEY, listFilter, registeredListBulk } from "../list-bulk"

/** Pagly: the plugin's bulk actions on Productos and Inventario, and the filter both sides read the same. */
describe("a list's bulk actions", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[LIST_BULK_KEY]
  })

  it("are the plugin's, and none without one", () => {
    expect(registeredListBulk()).toBeUndefined()

    const Actions = () => null
    const Progress = () => null
    ;(globalThis as Record<string, unknown>)[LIST_BULK_KEY] = { Actions, Progress }
    expect(registeredListBulk()).toEqual({ Actions, Progress })

    ;(globalThis as Record<string, unknown>)[LIST_BULK_KEY] = { Actions }
    expect(registeredListBulk()).toBeUndefined()
  })
})

describe("the filter a list is read with", () => {
  it("leaves out the page, the order, the fields and what is not set", () => {
    expect(
      listFilter({
        limit: 20,
        offset: 40,
        order: "-title",
        fields: "id",
        is_giftcard: false,
        q: "luz",
        status: ["draft"],
        tag_id: undefined,
        type_id: [],
        created_at: { $gte: "2026-12-01T00:00:00.000Z" },
      })
    ).toEqual({ q: "luz", status: ["draft"], created_at: { $gte: "2026-12-01T00:00:00.000Z" } })
  })

  it("reads Inventario's locations and measures as the server does", () => {
    expect(
      listFilter({
        location_levels: { location_id: [] },
        weight: 5,
        height: { $gt: "2", $lt: "9" },
        width: {},
        requires_shipping: false,
      })
    ).toEqual({ weight: 5, height: { $gt: 2, $lt: 9 }, requires_shipping: false })
    expect(listFilter({ location_levels: { location_id: ["sloc_1"] } })).toEqual({ location_levels: { location_id: ["sloc_1"] } })
  })
})
