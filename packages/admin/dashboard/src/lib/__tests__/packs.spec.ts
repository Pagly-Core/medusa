import { describe, expect, it } from "vitest"

import { linesBySet, readPack } from "../packs"

describe("readPack", () => {
  it("reads the plugin's mark on a pack's product", () => {
    const prices = { currency_code: "uyu", price: 80, original: 100, most: 90, most_original: 110 }

    expect(readPack({ metadata: { pagly_pack: { prices, available: 3, limited_by: "p" } } })).toEqual({ available: 3 })
    expect(readPack({ metadata: { pagly_pack: { prices, available: null } } })).toEqual({ available: null })
  })

  it.each([undefined, null, {}, { pagly_pack: "yes" }, { pagly_pack: null }])("is nothing for %j", (metadata) => {
    expect(readPack({ metadata } as never)).toBeNull()
  })
})

const line = (id: string, quantity: number, metadata: Record<string, unknown> | null = null) => ({ id, quantity, metadata })
const of = (key: string, unit: number, more: Record<string, unknown> = {}) => ({
  pagly_pack_id: "prod_luna",
  pagly_bundle_key: key,
  pagly_bundle_title: "Conjunto Luna",
  pagly_bundle_unit_quantity: unit,
  ...more,
})

describe("linesBySet", () => {
  it("puts a pack's lines under it, where the first of them was", () => {
    const [mug, ring, bag, chain] = [line("mug", 1), line("ring", 2, of("a", 1)), line("bag", 1), line("chain", 4, of("a", 2))]

    expect(linesBySet([mug, ring, bag, chain])).toEqual([
      { set: null, items: [mug] },
      { set: { key: "a", title: "Conjunto Luna", pack: true, count: 2 }, items: [ring, chain] },
      { set: null, items: [bag] },
    ])
  })

  it("keeps two choices of one pack apart", () => {
    expect(linesBySet([line("1", 1, of("a", 1)), line("2", 1, of("b", 1))]).map(({ set }) => set?.key)).toEqual(["a", "b"])
  })

  it("tells an offer's products from a pack", () => {
    const { pagly_pack_id: _pack, ...offer } = of("a", 1, { pagly_offer_id: "offer_1" })

    expect(linesBySet([line("1", 1, offer)])[0].set).toMatchObject({ pack: false })
  })

  it("leaves lines without a whole set, a name or a key as they are", () => {
    expect(linesBySet([line("1", 1, of("a", 2)), line("2", 1, of("", 1)), line("3", 1, of("c", 1, { pagly_bundle_title: 5 }))]).map(({ set }) => set)).toEqual([null, null, null])
  })
})
