import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

import { siblingsOf } from "../inventory-item-header"

const variant = (id: string, color: string, size: string, units: number) => ({
  id,
  options: [
    { option_id: "opt_size", value: size },
    { option_id: "opt_color", value: color },
  ],
  inventory_items: [
    { inventory_item_id: `item_${id}`, inventory: { location_levels: [{ stocked_quantity: units }] } },
  ],
})

describe("siblingsOf", () => {
  const all = [
    variant("v1", "Negro", "XS", 23),
    variant("v2", "Negro", "S", 41),
    variant("v3", "Rosa", "XS", 49),
  ]

  it("keeps the colour and varies the size, whatever order the options come in", () => {
    const own = {
      id: "v1",
      options: [
        { option_id: "opt_size", value: "XS", option: { title: "Talle" } },
        { option_id: "opt_color", value: "Negro", option: { title: "Color" } },
      ],
    }
    expect(siblingsOf(own, all)).toEqual([
      { id: "v1", itemId: "item_v1", label: "XS", units: 23, current: true },
      { id: "v2", itemId: "item_v2", label: "S", units: 41, current: false },
    ])
  })

  it("has none for a product's one version", () => {
    const own = {
      id: "v1",
      options: [{ option_id: "opt_d", value: "Default option value", option: { title: "Default option" } }],
    }
    expect(siblingsOf(own, all)).toEqual([])
  })
})
