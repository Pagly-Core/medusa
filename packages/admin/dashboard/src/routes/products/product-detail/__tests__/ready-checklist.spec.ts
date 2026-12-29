import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

import { makeVariant } from "../__fixtures__/product"
import { readyItems } from "../components/product-blockers/ready-checklist"

const product = (over: Record<string, unknown> = {}) => ({
  images: [{ id: "img_1", url: "https://cdn/a.jpg" }],
  thumbnail: "https://cdn/a.jpg",
  description: "<p>Una correa.</p>",
  weight: 200,
  length: 20,
  width: 20,
  height: 20,
  ...over,
}) as any

const priced = () =>
  makeVariant(null, "S", {
    prices: [{ amount: 1000, currency_code: "uyu" }],
    inventory_quantity: 38,
    manage_inventory: true,
  } as any)

const done = (items: ReturnType<typeof readyItems>) =>
  Object.fromEntries(items.map((i) => [i.id, i.done]))

describe("readyItems", () => {
  it("lists the six items in the Figma's order, alt text last", () => {
    const items = readyItems({
      product: product(),
      variants: [priced()],
      currency: "uyu",
      alts: { enabled: true, urls: ["https://cdn/a.jpg"], missing: 1 },
    })
    expect(items.map((i) => i.id)).toEqual([
      "photos",
      "price",
      "stock",
      "description",
      "measures",
      "alt",
    ])
    expect(done(items)).toEqual({
      photos: true,
      price: true,
      stock: true,
      description: true,
      measures: true,
      alt: false,
    })
  })

  it("counts a description of empty paragraphs as missing, and measures only with all four", () => {
    const items = readyItems({
      product: product({ description: "<p> </p>", height: null }),
      variants: [priced()],
      currency: "uyu",
      alts: null,
    })
    expect(done(items)).toMatchObject({ description: false, measures: false })
  })

  it("asks for a price until every variant has one in the store's currency", () => {
    const unpriced = makeVariant(null, "M", { prices: [] } as any)
    const items = readyItems({
      product: product(),
      variants: [priced(), unpriced],
      currency: "uyu",
      alts: null,
    })
    expect(done(items).price).toBe(false)
  })

  it("leaves alt text out when the media library can't say, or there are no photos", () => {
    const base = { variants: [priced()], currency: "uyu" }
    expect(
      readyItems({ ...base, product: product(), alts: { enabled: false, urls: [], missing: 0 } }).map((i) => i.id)
    ).not.toContain("alt")
    expect(
      readyItems({
        ...base,
        product: product({ images: [], thumbnail: null }),
        alts: { enabled: true, urls: [], missing: 0 },
      }).map((i) => i.id)
    ).not.toContain("alt")
  })

  it("takes a variant sold without stock (backorder, or a part's cover such as a preorder) as ready", () => {
    const backorder = makeVariant(null, "S", { inventory_quantity: 0, allow_backorder: true } as any)
    expect(
      done(readyItems({ product: product(), variants: [backorder], currency: "uyu", alts: null })).stock
    ).toBe(true)
    const covered = makeVariant(null, "M", { inventory_quantity: 0 } as any)
    expect(
      done(
        readyItems({
          product: product(),
          variants: [covered],
          currency: "uyu",
          alts: null,
          cover: { row: "En preventa", summary: "En preventa" },
        })
      ).stock
    ).toBe(true)
  })

  it("takes an untracked variant as in stock", () => {
    const untracked = makeVariant(null, "S", {
      prices: [{ amount: 1, currency_code: "uyu" }],
      manage_inventory: false,
      inventory_quantity: 0,
    } as any)
    expect(
      done(readyItems({ product: product(), variants: [untracked], currency: "uyu", alts: null })).stock
    ).toBe(true)
  })
})

describe("readyItems, the store's channel", () => {
  it("adds the channel only when the product is in none", () => {
    const base = { variants: [priced()], currency: "uyu", alts: null }
    expect(
      readyItems({ ...base, product: product({ sales_channels: [] }) }).find((i) => i.id === "channel")
    ).toEqual({ id: "channel", done: false, fix: "sales-channels" })
    expect(
      readyItems({ ...base, product: product({ sales_channels: [{ id: "sc_1" }] }) }).map((i) => i.id)
    ).not.toContain("channel")
    expect(readyItems({ ...base, product: product() }).map((i) => i.id)).not.toContain("channel")
  })
})

describe("a draft pack's list", () => {
  const items = (available: number | null) =>
    readyItems({
      product: product({ weight: null, length: null, metadata: { pagly_pack: { available } } }),
      variants: [makeVariant(null, null, { manage_inventory: false } as any)],
      currency: "uyu",
      alts: null,
    })

  it("asks no measures of it: its products are what ships", () => {
    expect(items(3).map((i) => i.id)).toEqual(["photos", "price", "stock", "description"])
  })

  it("has stock when there are packs to sell", () => {
    expect(done(items(3)).stock).toBe(true)
    expect(done(items(null)).stock).toBe(true)
    expect(done(items(0)).stock).toBe(false)
  })

  it("leaves its price and stock to its own cards: no form to go to", () => {
    expect(items(0).filter((i) => i.fix === null).map((i) => i.id)).toEqual(["price", "stock"])
    expect(items(0).find((i) => i.id === "photos")!.fix).toBe("media?view=edit")
  })
})
