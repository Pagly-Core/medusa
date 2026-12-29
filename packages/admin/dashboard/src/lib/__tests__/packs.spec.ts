import { describe, expect, it } from "vitest"

import { linesBySet, packPriceRange, readPack } from "../packs"

describe("readPack", () => {
  it("reads the plugin's mark on a pack's product", () => {
    const prices = { currency_code: "uyu", price: 80, original: 100, most: 90, most_original: 110 }

    expect(readPack({ metadata: { pagly_pack: { prices, available: 3, limited_by: "p" } } })).toEqual({ available: 3, prices })
    expect(readPack({ metadata: { pagly_pack: { prices, available: null } } })).toEqual({ available: null, prices })
  })

  it.each([undefined, null, {}, { pagly_pack: "yes" }, { pagly_pack: null }])("is nothing for %j", (metadata) => {
    expect(readPack({ metadata } as never)).toBeNull()
  })
})

describe("packPriceRange", () => {
  const prices = { currency_code: "uyu", price: 80, original: 100, most: 90, most_original: 110 }

  it("goes from the least to the most a pack costs, in the currency asked", () => {
    expect(packPriceRange({ metadata: { pagly_pack: { prices, available: 3 } } }, "UYU")).toEqual({ min: 80, max: 90 })
  })

  it.each([
    [{ pagly_pack: { prices, available: 3 } }, "usd"],
    [{ pagly_pack: { prices: null, available: 3 } }, "uyu"],
    [{}, "uyu"],
  ])("is nothing for %j in %s", (metadata, currency) => {
    expect(packPriceRange({ metadata }, currency)).toBeNull()
  })
})

const line = (id: string, quantity: number, metadata: Record<string, unknown> | null = null) => ({ id, quantity, metadata })
/** A piece of a pack of two. */
const of = (key: string, position: number, unit = 1, more: Record<string, unknown> = {}) => ({
  pagly_pack_id: "prod_luna",
  pagly_bundle_key: key,
  pagly_bundle_title: "Conjunto Luna",
  pagly_bundle_item_id: `item_${position}`,
  pagly_bundle_unit_quantity: unit,
  pagly_bundle_position: position,
  pagly_bundle_size: 2,
  ...more,
})
const sets = (...lines: ReturnType<typeof line>[]) => linesBySet(lines).map(({ set, items }) => [set && `${set.key} ${set.count}`, items.map(({ id }) => id).join(" ")])

describe("linesBySet", () => {
  it("puts a pack's lines under it, in its order, where the first of them was", () => {
    expect(sets(line("mug", 1), line("chain", 4, of("a", 2, 2)), line("bag", 1), line("ring", 2, of("a", 1)))).toEqual([
      [null, "mug"],
      ["a 2", "ring chain"],
      [null, "bag"],
    ])
  })

  it("keeps two choices of one pack apart", () => {
    expect(sets(line("1", 1, of("a", 1)), line("2", 1, of("a", 2)), line("3", 1, of("b", 1)), line("4", 1, of("b", 2)))).toEqual([["a 1", "1 2"], ["b 1", "3 4"]])
  })

  it("tells an offer's products from a pack", () => {
    const offer = { pagly_pack_id: undefined, pagly_offer_id: "offer_1" }

    expect(linesBySet([line("1", 1, of("a", 1, 1, offer)), line("2", 1, of("a", 2, 1, offer))])[0].set).toMatchObject({ title: "Conjunto Luna", pack: false })
  })

  it("adds up a piece saved in two lines", () => {
    expect(sets(line("1", 1, of("a", 1)), line("2", 2, of("a", 2)), line("3", 1, of("a", 1)))).toEqual([["a 2", "1 3 2"]])
  })

  it.each([
    ["one was taken out", [line("1", 1, of("a", 1))]],
    ["there are more of one", [line("1", 3, of("a", 1)), line("2", 2, of("a", 2))]],
    ["one is short of its units", [line("1", 1, of("a", 1)), line("2", 1, of("a", 2, 2))]],
    ["they don't say how many they are", [line("1", 1, of("a", 1, 1, { pagly_bundle_size: undefined })), line("2", 1, of("a", 2, 1, { pagly_bundle_size: undefined }))]],
    ["there is no name", [line("1", 1, of("a", 1, 1, { pagly_bundle_title: 5 })), line("2", 1, of("a", 2, 1, { pagly_bundle_title: 5 }))]],
  ])("is no pack when %s: its lines are like any other", (_why, lines) => {
    expect(sets(...lines)).toEqual(lines.map(({ id }) => [null, id]))
  })
})
