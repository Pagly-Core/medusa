import { getFulfillmentLocationIdsByVariant } from "../fulfillment-locations"
import { prepareConfirmInventoryInput } from "../prepare-confirm-inventory-input"

/**
 * An order is reserved where each item will be fulfilled from: the location
 * of the shipping method that serves the item's profile. Albura: a workshop
 * picked up at the Showroom, a cushion delivered from the Depósito, both
 * stocked at both places.
 */

const SHOWROOM = "sloc_showroom"
const DEPOSITO = "sloc_deposito"

const cartItem = (
  variantId: string,
  profileId: string | null,
  requiresShipping = true
) => ({
  variant_id: variantId,
  requires_shipping: requiresShipping,
  variant: {
    id: variantId,
    product: { shipping_profile: profileId ? { id: profileId } : null },
  },
})

const option = (id: string, profileId: string, locationId?: string) => ({
  id,
  shipping_profile_id: profileId,
  service_zone: {
    fulfillment_set: { location: locationId ? { id: locationId } : null },
  },
})

const pickup = option("so_pickup", "sp_talleres", SHOWROOM)
const home = option("so_home", "sp_default", DEPOSITO)

describe("getFulfillmentLocationIdsByVariant", () => {
  it("gives each item the location of the shipping method of its own profile", () => {
    expect(
      getFulfillmentLocationIdsByVariant(
        [
          cartItem("pv_workshop", "sp_talleres"),
          cartItem("pv_cushion", "sp_default"),
        ],
        [pickup, home]
      )
    ).toEqual({ pv_workshop: SHOWROOM, pv_cushion: DEPOSITO })
  })

  it("gives no location to items that don't ship, have no profile, or whose method has no location", () => {
    expect(
      getFulfillmentLocationIdsByVariant(
        [
          cartItem("pv_gift_card", null, false),
          cartItem("pv_unprofiled", null),
          cartItem("pv_not_shipped", "sp_default", false),
          cartItem("pv_workshop", "sp_talleres"),
        ],
        [option("so_pickup", "sp_talleres"), home]
      )
    ).toEqual({})
  })
})

const stockedEverywhere = (variantId: string, inventoryItemId: string) => ({
  id: variantId,
  manage_inventory: true,
  allow_backorder: false,
  inventory_items: [
    {
      inventory_item_id: inventoryItemId,
      variant_id: variantId,
      required_quantity: 1,
      // The Showroom's level comes first, as it does when it was made first.
      inventory: [SHOWROOM, DEPOSITO].map((locationId) => ({
        location_levels: {
          stocked_quantity: 10,
          reserved_quantity: 0,
          location_id: locationId,
          stock_locations: [{ id: locationId, sales_channels: [{ id: "sc_1" }] }],
        },
      })),
    },
  ],
})

const input = {
  sales_channel_id: "sc_1",
  variants: [
    stockedEverywhere("pv_workshop", "ii_workshop"),
    stockedEverywhere("pv_cushion", "ii_cushion"),
  ],
  items: [
    { id: "ordli_workshop", variant_id: "pv_workshop", quantity: 1 },
    { id: "ordli_cushion", variant_id: "pv_cushion", quantity: 1 },
  ],
} as any

const firstLocationOf = (items: any[], id: string) =>
  items.find((item) => item.id === id).location_ids[0]

describe("prepareConfirmInventoryInput: the item's fulfillment location", () => {
  it("puts the item's fulfillment location first, where it's reserved", () => {
    const { items } = prepareConfirmInventoryInput({
      input,
      fulfillment_location_ids: {
        ordli_workshop: SHOWROOM,
        ordli_cushion: DEPOSITO,
      },
    })

    expect(firstLocationOf(items, "ordli_workshop")).toBe(SHOWROOM)
    expect(firstLocationOf(items, "ordli_cushion")).toBe(DEPOSITO)
    // The other locations stay as alternatives for the availability check.
    expect(
      items.find((item) => item.id === "ordli_cushion")!.location_ids
    ).toEqual([DEPOSITO, SHOWROOM])
  })

  it("keeps the location that has the stock when the fulfillment location doesn't", () => {
    const outAtDeposito = {
      ...input,
      variants: [
        {
          ...stockedEverywhere("pv_cushion", "ii_cushion"),
          inventory_items: [
            {
              ...stockedEverywhere("pv_cushion", "ii_cushion")
                .inventory_items[0],
              inventory: [
                {
                  location_levels: {
                    stocked_quantity: 10,
                    reserved_quantity: 0,
                    location_id: SHOWROOM,
                    stock_locations: [
                      { id: SHOWROOM, sales_channels: [{ id: "sc_1" }] },
                    ],
                  },
                },
                {
                  location_levels: {
                    stocked_quantity: 0,
                    reserved_quantity: 0,
                    location_id: DEPOSITO,
                    stock_locations: [
                      { id: DEPOSITO, sales_channels: [{ id: "sc_1" }] },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
      items: [{ id: "ordli_cushion", variant_id: "pv_cushion", quantity: 1 }],
    }

    const { items } = prepareConfirmInventoryInput({
      input: outAtDeposito,
      fulfillment_location_ids: { ordli_cushion: DEPOSITO },
    })

    expect(items[0].location_ids).toEqual([SHOWROOM])
  })

  it("leaves the order as it was without fulfillment locations (draft orders, claims, exchanges, edits)", () => {
    const { items } = prepareConfirmInventoryInput({ input })

    expect(firstLocationOf(items, "ordli_workshop")).toBe(SHOWROOM)
    expect(firstLocationOf(items, "ordli_cushion")).toBe(SHOWROOM)
  })

  const level = (locationId: string, stocked: number) => ({
    location_levels: {
      stocked_quantity: stocked,
      reserved_quantity: 0,
      location_id: locationId,
      stock_locations: [{ id: locationId, sales_channels: [{ id: "sc_1" }] }],
    },
  })

  const kit = (depositoStockOfPartB: number) => ({
    sales_channel_id: "sc_1",
    variants: [
      {
        id: "pv_kit",
        manage_inventory: true,
        allow_backorder: false,
        inventory_items: [
          {
            inventory_item_id: "ii_part_a",
            variant_id: "pv_kit",
            required_quantity: 1,
            inventory: [level(SHOWROOM, 10), level(DEPOSITO, 10)],
          },
          {
            inventory_item_id: "ii_part_b",
            variant_id: "pv_kit",
            required_quantity: 1,
            inventory: [
              level(SHOWROOM, 10),
              level(DEPOSITO, depositoStockOfPartB),
            ],
          },
        ],
      },
    ],
    items: [{ id: "ordli_kit", variant_id: "pv_kit", quantity: 1 }],
  })

  const firstLocationOfPart = (items: any[], inventoryItemId: string) =>
    items.find((item) => item.inventory_item_id === inventoryItemId)!
      .location_ids[0]

  it("keeps a kit's parts together: its fulfillment location goes first only when it holds every part", () => {
    const whole = prepareConfirmInventoryInput({
      input: kit(10) as any,
      fulfillment_location_ids: { ordli_kit: DEPOSITO },
    }).items
    const partBMissing = prepareConfirmInventoryInput({
      input: kit(0) as any,
      fulfillment_location_ids: { ordli_kit: DEPOSITO },
    }).items

    expect(firstLocationOfPart(whole, "ii_part_a")).toBe(DEPOSITO)
    expect(firstLocationOfPart(whole, "ii_part_b")).toBe(DEPOSITO)
    // Not split between the Depósito (part A) and the Showroom (part B).
    expect(firstLocationOfPart(partBMissing, "ii_part_a")).toBe(SHOWROOM)
    expect(firstLocationOfPart(partBMissing, "ii_part_b")).toBe(SHOWROOM)
  })

  it("leaves the order as it was when no location has enough stock (the line is backordered)", () => {
    const backordered = {
      sales_channel_id: "sc_1",
      variants: [
        {
          id: "pv_cushion",
          manage_inventory: true,
          allow_backorder: true,
          inventory_items: [
            {
              inventory_item_id: "ii_cushion",
              variant_id: "pv_cushion",
              required_quantity: 1,
              inventory: [level(SHOWROOM, 2), level(DEPOSITO, 0)],
            },
          ],
        },
      ],
      items: [{ id: "ordli_cushion", variant_id: "pv_cushion", quantity: 3 }],
    }

    const { items } = prepareConfirmInventoryInput({
      input: backordered as any,
      fulfillment_location_ids: { ordli_cushion: DEPOSITO },
    })

    expect(items[0].location_ids).toEqual([SHOWROOM, DEPOSITO])
  })
  it("counts what earlier lines already reserved at the fulfillment location from the same inventory item", () => {
    // A cushion on its own and a pack that holds the same cushion, 3 of each,
    // delivered from the Depósito, which has 4: only the first fits there.
    const shared = {
      sales_channel_id: "sc_1",
      variants: ["pv_cushion", "pv_pack"].map((variantId) => ({
        id: variantId,
        manage_inventory: true,
        allow_backorder: false,
        inventory_items: [
          {
            inventory_item_id: "ii_cushion",
            variant_id: variantId,
            required_quantity: 1,
            inventory: [level(SHOWROOM, 10), level(DEPOSITO, 4)],
          },
        ],
      })),
      items: [
        { id: "ordli_cushion", variant_id: "pv_cushion", quantity: 3 },
        { id: "ordli_pack", variant_id: "pv_pack", quantity: 3 },
      ],
    }

    const { items } = prepareConfirmInventoryInput({
      input: shared as any,
      fulfillment_location_ids: {
        ordli_cushion: DEPOSITO,
        ordli_pack: DEPOSITO,
      },
    })

    expect(firstLocationOf(items, "ordli_cushion")).toBe(DEPOSITO)
    expect(firstLocationOf(items, "ordli_pack")).toBe(SHOWROOM)
  })
  const sharedItem = (
    showroomStock: number,
    depositoStock: number,
    lines: { id: string; variant: string; quantity: number }[]
  ) => ({
    sales_channel_id: "sc_1",
    variants: lines.map(({ variant }) => ({
      id: variant,
      manage_inventory: true,
      allow_backorder: false,
      inventory_items: [
        {
          inventory_item_id: "ii_linen",
          variant_id: variant,
          required_quantity: 1,
          inventory: [
            level(SHOWROOM, showroomStock),
            level(DEPOSITO, depositoStock),
          ],
        },
      ],
    })),
    items: lines.map(({ id, variant, quantity }) => ({
      id,
      variant_id: variant,
      quantity,
    })),
  })

  it("counts what a line without a fulfillment location takes before preferring that location for a later line", () => {
    // Showroom 2, Depósito 4. Line A (3) only fits at the Depósito; line B (2)
    // wants the Depósito too, where only 1 is left, so it goes to the Showroom.
    const { items } = prepareConfirmInventoryInput({
      input: sharedItem(2, 4, [
        { id: "ordli_a", variant: "pv_a", quantity: 3 },
        { id: "ordli_b", variant: "pv_b", quantity: 2 },
      ]) as any,
      fulfillment_location_ids: { ordli_b: DEPOSITO },
    })

    expect(firstLocationOf(items, "ordli_a")).toBe(DEPOSITO)
    expect(firstLocationOf(items, "ordli_b")).toBe(SHOWROOM)
  })

  it("doesn't reserve a later line at a location earlier lines already used up", () => {
    // Showroom 4, Depósito 4, two lines of 3: the second can't fit at the
    // Showroom after the first, so it's reserved at the Depósito.
    const { items } = prepareConfirmInventoryInput({
      input: sharedItem(4, 4, [
        { id: "ordli_a", variant: "pv_a", quantity: 3 },
        { id: "ordli_b", variant: "pv_b", quantity: 3 },
      ]) as any,
    })

    expect(firstLocationOf(items, "ordli_a")).toBe(SHOWROOM)
    expect(firstLocationOf(items, "ordli_b")).toBe(DEPOSITO)
  })
})
