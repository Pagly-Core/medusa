import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { listShippingOptionsForCartWorkflow } from "../list-shipping-options-for-cart"

/**
 * A store with two locations (Albura): workshops are on their own profile
 * ("Talleres") and are only picked up at the Showroom, where their seats are
 * stocked; cushions are on the default profile, stocked at the Depósito and
 * delivered from there. An option's `insufficient_inventory` is about the
 * items that option serves (its profile's), not every item in the cart.
 */

const SHOWROOM = "sloc_showroom"
const DEPOSITO = "sloc_deposito"

const stockLocations = [
  {
    id: SHOWROOM,
    name: "Showroom",
    address: { id: "laddr_1", address_1: "Street 1", country_code: "uy" },
    fulfillment_sets: [{ id: "fuset_pickup" }],
  },
  {
    id: DEPOSITO,
    name: "Depósito",
    address: { id: "laddr_2", address_1: "Street 2", country_code: "uy" },
    fulfillment_sets: [{ id: "fuset_shipping" }],
  },
]

const zoneAt = (
  fulfillmentSetId: string,
  locationId: string,
  type: string
) => ({
  fulfillment_set_id: fulfillmentSetId,
  fulfillment_set: { type, location: { id: locationId } },
})

const allOptions = [
  {
    id: "so_workshop_pickup",
    name: "Retiro en Showroom",
    price_type: "flat",
    shipping_profile_id: "sp_talleres",
    service_zone: zoneAt("fuset_pickup", SHOWROOM, "pickup"),
    calculated_price: { calculated_amount: 0 },
  },
  {
    id: "so_default_pickup",
    name: "Retiro en Showroom",
    price_type: "flat",
    shipping_profile_id: "sp_default",
    service_zone: zoneAt("fuset_pickup", SHOWROOM, "pickup"),
    calculated_price: { calculated_amount: 0 },
  },
  {
    id: "so_home",
    name: "Envío a domicilio",
    price_type: "flat",
    shipping_profile_id: "sp_default",
    service_zone: zoneAt("fuset_shipping", DEPOSITO, "shipping"),
    calculated_price: { calculated_amount: 500 },
  },
]

const asList = (value: unknown): unknown[] | undefined => {
  if (value === undefined || value === null) {
    return undefined
  }
  return Array.isArray(value) ? value : [value]
}

const filterOptions = (filters: Record<string, any> = {}, ids?: unknown) => {
  const idList = asList(ids) ?? asList(filters.id)
  const profileList = asList(filters.shipping_profile_id)

  return allOptions.filter(
    (option) =>
      (!idList || idList.includes(option.id)) &&
      (!profileList || profileList.includes(option.shipping_profile_id))
  )
}

type Stock = Record<string, number>

const item = (
  id: string,
  profileId: string | null,
  stock: Stock,
  {
    quantity = 1,
    allowBackorder = false,
    manageInventory = true,
    requiresShipping = true,
    inventoryItemId = `iitem_${id}`,
    requiredQuantity = 1,
  }: {
    quantity?: number
    allowBackorder?: boolean
    manageInventory?: boolean
    requiresShipping?: boolean
    inventoryItemId?: string
    requiredQuantity?: number
  } = {}
) => ({
  id,
  quantity,
  total: 1000,
  requires_shipping: requiresShipping,
  variant: {
    id: `variant_${id}`,
    manage_inventory: manageInventory,
    allow_backorder: allowBackorder,
    inventory_items: [
      {
        inventory_item_id: inventoryItemId,
        required_quantity: requiredQuantity,
        inventory: {
          requires_shipping: requiresShipping,
          location_levels: Object.entries(stock).map(
            ([location_id, available_quantity]) => ({
              location_id,
              available_quantity,
            })
          ),
        },
      },
    ],
    product: {
      id: `prod_${id}`,
      shipping_profile: profileId ? { id: profileId } : null,
    },
  },
})

const workshop = (stock: Stock = { [SHOWROOM]: 8 }, options = {}) =>
  item("workshop", "sp_talleres", stock, options)
const cushion = (stock: Stock = { [DEPOSITO]: 5 }, options = {}) =>
  item("cushion", "sp_default", stock, options)

const buildContainer = (items: any[]) => {
  const graph = jest.fn(async ({ entity }) => {
    switch (entity) {
      case "cart":
        return {
          data: [
            {
              id: "cart_1",
              sales_channel_id: "sc_1",
              region_id: "reg_1",
              currency_code: "uyu",
              shipping_address: { country_code: "uy" },
              items,
            },
          ],
        }
      case "sales_channels":
        return { data: [{ stock_locations: stockLocations }] }
      default:
        return { data: [] }
    }
  })

  const remoteQuery = jest.fn(async ({ variables }) =>
    filterOptions(variables.filters, variables.id)
  )

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
    [ContainerRegistrationKeys.REMOTE_QUERY]: asValue(remoteQuery),
    [Modules.FULFILLMENT]: asValue({
      calculateShippingOptionsPrices: jest.fn(async () => []),
    }),
  })

  return container
}

const run = async (items: any[], isReturn = false) => {
  const { result } = await listShippingOptionsForCartWorkflow(
    buildContainer(items)
  ).run({ input: { cart_id: "cart_1", is_return: isReturn } })

  return Object.fromEntries(
    (result as any[]).map((option) => [
      option.id,
      option.insufficient_inventory,
    ])
  )
}

describe("listShippingOptionsForCartWorkflow: insufficient_inventory in a cart of several profiles", () => {
  it("checks each option against its own profile's items only (workshop at the Showroom, cushion at the Depósito)", async () => {
    const result = await run([workshop(), cushion()])

    expect(result).toEqual({
      so_workshop_pickup: false,
      // The cushion isn't at the Showroom, but the Depósito's stock can be
      // picked up there (decision 2026-12-03, N-67).
      so_default_pickup: false,
      so_home: false,
    })
  })

  it("flags only the workshop pickup when the workshop is out of seats", async () => {
    const result = await run([workshop({ [SHOWROOM]: 0 }), cushion()])

    expect(result.so_workshop_pickup).toBe(true)
    expect(result.so_home).toBe(false)
  })

  it("flags only home delivery when the cushion is out of stock at the Depósito", async () => {
    const result = await run([
      workshop(),
      cushion({ [DEPOSITO]: 1 }, { quantity: 2 }),
    ])

    expect(result.so_workshop_pickup).toBe(false)
    expect(result.so_home).toBe(true)
  })

  describe("a pickup counts the stock of every location of the channel (decision 2026-12-03, N-67)", () => {
    it("offers a default pickup at the Showroom for a cushion stocked only at the Depósito", async () => {
      const result = await run([cushion()])

      expect(result).toEqual({ so_default_pickup: false, so_home: false })
    })

    it("still flags the pickup when no location has the stock", async () => {
      const result = await run([cushion({ [SHOWROOM]: 0, [DEPOSITO]: 0 })])

      expect(result).toEqual({ so_default_pickup: true, so_home: true })
    })

    it("doesn't count a location outside the cart's sales channel", async () => {
      const result = await run([cushion({ sloc_elsewhere: 10 })])

      expect(result).toEqual({ so_default_pickup: true, so_home: true })
    })

    it("still flags a delivery from a location without the stock", async () => {
      const result = await run([cushion({ [SHOWROOM]: 5, [DEPOSITO]: 0 })])

      expect(result).toEqual({ so_default_pickup: false, so_home: true })
    })

    it("flags the pickup when a line's quantity is only there split across locations, as a reservation never splits a line", async () => {
      const result = await run([
        cushion({ [SHOWROOM]: 3, [DEPOSITO]: 2 }, { quantity: 5 }),
      ])

      expect(result.so_default_pickup).toBe(true)
    })

    it("offers the pickup when each line fits at one location, counting what the earlier lines take", async () => {
      const lines = (showroom: number, deposito: number) => [
        item(
          "cushion",
          "sp_default",
          { [SHOWROOM]: showroom, [DEPOSITO]: deposito },
          {
            quantity: 3,
            inventoryItemId: "iitem_linen",
          }
        ),
        item(
          "pack",
          "sp_default",
          { [SHOWROOM]: showroom, [DEPOSITO]: deposito },
          {
            quantity: 3,
            inventoryItemId: "iitem_linen",
          }
        ),
      ]

      expect((await run(lines(3, 3))).so_default_pickup).toBe(false)
      expect((await run(lines(3, 2))).so_default_pickup).toBe(true)
    })

    it("counts a kit's units at each location", async () => {
      const kits = (deposito: number) =>
        item(
          "kit",
          "sp_default",
          { [DEPOSITO]: deposito },
          {
            quantity: 3,
            requiredQuantity: 2,
          }
        )

      expect((await run([kits(6)])).so_default_pickup).toBe(false)
      expect((await run([kits(5)])).so_default_pickup).toBe(true)
    })
  })

  it("doesn't flag an option for its profile's items that allow backorders or aren't tracked", async () => {
    const result = await run([
      workshop(),
      cushion({}, { allowBackorder: true }),
    ])
    const untracked = await run([
      workshop(),
      cushion({}, { manageInventory: false }),
    ])

    expect(result.so_home).toBe(false)
    expect(untracked.so_home).toBe(false)
  })

  it("doesn't count a tracked line with no shipping profile against any option, since no option ships it", async () => {
    const unprofiled = item("unprofiled", null, {})

    const result = await run([workshop(), cushion(), unprofiled])

    expect(result.so_workshop_pickup).toBe(false)
    expect(result.so_home).toBe(false)
  })

  it("keeps checking every item against return options, which aren't chosen per profile", async () => {
    const result = await run([workshop(), cushion()], true)

    // The workshop has no level at the Depósito and the cushion none at the Showroom.
    expect(result).toEqual({
      so_workshop_pickup: true,
      so_default_pickup: true,
      so_home: true,
    })
  })
  it("counts a kit's units of its inventory item, not just the line's quantity", async () => {
    // 3 kits of 2 cushions each need 6 at the Depósito, which has 4.
    const kits = item(
      "kit",
      "sp_default",
      { [DEPOSITO]: 4 },
      {
        quantity: 3,
        requiredQuantity: 2,
      }
    )

    const result = await run([workshop(), kits])

    expect(result.so_home).toBe(true)
  })

  it("adds up the lines of its profile that draw on the same inventory item", async () => {
    const lines = (depositoStock: number) => [
      workshop(),
      item(
        "cushion",
        "sp_default",
        { [DEPOSITO]: depositoStock },
        {
          quantity: 3,
          inventoryItemId: "iitem_linen",
        }
      ),
      item(
        "pack",
        "sp_default",
        { [DEPOSITO]: depositoStock },
        {
          quantity: 3,
          inventoryItemId: "iitem_linen",
        }
      ),
    ]

    expect((await run(lines(4))).so_home).toBe(true)
    expect((await run(lines(6))).so_home).toBe(false)
  })
})
