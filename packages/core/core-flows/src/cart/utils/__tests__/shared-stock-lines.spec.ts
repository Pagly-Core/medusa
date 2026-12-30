import { MathBN } from "@medusajs/framework/utils"
import { prepareConfirmInventoryInput } from "../prepare-confirm-inventory-input"

const link = (
  variant_id: string,
  inventory_item_id: string,
  required_quantity: number,
  stock: Record<string, number>
) => ({
  variant_id,
  inventory_item_id,
  required_quantity,
  inventory: {
    location_levels: Object.entries(stock).map(([location_id, stocked]) => ({
      location_id,
      stocked_quantity: stocked,
      reserved_quantity: 0,
      stock_locations: [{ id: location_id, sales_channels: [{ id: "sc_1" }] }],
    })),
  },
})

const variant = (
  id: string,
  inventory_items: ReturnType<typeof link>[],
  settings = {}
) => ({ id, manage_inventory: true, inventory_items, ...settings })

const prepare = (
  input: Record<string, unknown>,
  fulfillment_location_ids?: Record<string, string>
) =>
  prepareConfirmInventoryInput({
    input: { sales_channel_id: "sc_1", ...input } as any,
    fulfillment_location_ids,
  }).items

/** Where each line is reserved, and how much of it. */
const places = (items: ReturnType<typeof prepare>) =>
  Object.fromEntries(
    items.map((item) => [
      `${item.id}:${item.inventory_item_id}`,
      [
        item.location_ids[0],
        MathBN.mult(item.quantity, item.required_quantity).toNumber(),
      ],
    ])
  )

describe("prepareConfirmInventoryInput: lines that share stock", () => {
  const ring = (stock: Record<string, number>, settings = {}) =>
    variant("ring", [link("ring", "ii_ring", 1, stock)], settings)

  const two = [
    { id: "li_1", variant_id: "ring", quantity: 1 },
    { id: "li_2", variant_id: "ring", quantity: 1 },
  ]

  it("keeps two lines of one variant, each with its own quantity", () => {
    const items = prepare({
      variants: [ring({ a: 3 })],
      items: [
        { id: "li_1", variant_id: "ring", quantity: 2 },
        { id: "li_2", variant_id: "ring", quantity: 1 },
      ],
    })

    expect(items.map(({ id, quantity }) => [id, quantity])).toEqual([
      ["li_1", 2],
      ["li_2", 1],
    ])
  })

  it.each([
    [
      "by their id, in any order",
      [
        { id: "li_2", variant_id: "ring", quantity: 3 },
        { id: "li_1", variant_id: "ring", quantity: 2 },
      ],
    ],
    [
      "each its own when they have no id",
      [
        { data: { variant_id: "ring", quantity: 2 } },
        { data: { variant_id: "ring", quantity: 3 } },
      ],
    ],
  ])("updates two lines of one variant %s", (_, itemsToUpdate) => {
    const input = {
      variants: [ring({ a: 9 })],
      items: two.map((item) => ({ ...item })),
      itemsToUpdate,
    }

    expect(prepare(input).map(({ id, quantity }) => [id, quantity])).toEqual([
      ["li_1", 2],
      ["li_2", 3],
    ])
    expect(input.items).toEqual(two)
  })

  it("gives a kit and its own part what each takes of the item they share", () => {
    const items = prepare({
      variants: [
        variant("kit", [
          link("kit", "ii_ring", 2, { a: 3 }),
          link("kit", "ii_box", 1, { a: 1 }),
        ]),
        ring({ a: 3 }),
      ],
      items: [
        { id: "li_kit", variant_id: "kit", quantity: 1 },
        { id: "li_ring", variant_id: "ring", quantity: 1 },
      ],
    })

    expect(places(items)).toEqual({
      "li_kit:ii_ring": ["a", 2],
      "li_kit:ii_box": ["a", 1],
      "li_ring:ii_ring": ["a", 1],
    })
  })

  // Each location is compared with all it is asked for, so where the lines go
  // decides whether they can be sold.
  it.each([
    ["the largest needs the place the first took", [2, 3], { a: 3, b: 2 }],
    ["the small ones fill a place together", [3, 2, 2], { a: 4, b: 3 }],
  ])("finds room for all when %s", (_, quantities, stock) => {
    const items = prepare({
      variants: [ring(stock)],
      items: quantities.map((quantity, i) => ({
        id: `li_${i}`,
        variant_id: "ring",
        quantity,
      })),
    })

    const asked: Record<string, number> = {}
    Object.values(places(items)).forEach(([location, quantity]) => {
      asked[location] = (asked[location] ?? 0) + (quantity as number)
    })

    expect(items).toHaveLength(quantities.length)
    expect(asked).toEqual(stock)
  })

  // None of these fits in the order they come.
  it.each([
    [
      "keeps the location a line is fulfilled from",
      [2, 3, 3],
      { a: 3, b: 3, c: 2 },
      { li_1: "b" },
      ["c", "b", "a"],
    ],
    [
      "gives up the location a line is fulfilled from when the rest need it",
      [2, 3],
      { a: 3, b: 2 },
      { li_0: "a" },
      ["b", "a"],
    ],
  ])(
    "%s while it finds room for all",
    (_, quantities, stock, own, expected) => {
      const items = prepare(
        {
          variants: [ring(stock as any)],
          items: quantities.map((quantity, i) => ({
            id: `li_${i}`,
            variant_id: "ring",
            quantity,
          })),
        },
        own as any
      )

      const placed = places(items)
      expect(quantities.map((_, i) => placed[`li_${i}:ii_ring`][0])).toEqual(
        expected
      )
    }
  )

  it("gives the stock to the line that can't be backordered", () => {
    const items = prepare({
      variants: [
        ring({ a: 3, b: 5 }),
        variant("pack", [link("pack", "ii_ring", 4, { a: 3, b: 5 })], {
          allow_backorder: true,
        }),
      ],
      items: [
        { id: "li_pack", variant_id: "pack", quantity: 1 },
        { id: "li_ring", variant_id: "ring", quantity: 4 },
      ],
    })

    expect(places(items)["li_ring:ii_ring"]).toEqual(["b", 4])
  })

  it("leaves the lines as they came when they don't all fit", () => {
    const items = prepare({
      variants: [ring({ a: 3 })],
      items: [
        { id: "li_1", variant_id: "ring", quantity: 2 },
        { id: "li_2", variant_id: "ring", quantity: 3 },
      ],
    })

    expect(places(items)).toEqual({
      "li_1:ii_ring": ["a", 2],
      "li_2:ii_ring": ["a", 3],
    })
  })
})
