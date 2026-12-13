import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * A container for the cart shipping workflows: the cart, its sales channel's
 * location and two default-profile options (one flat, one a carrier's), with
 * what the workflows hand the pricing module and the carrier captured.
 */

const serviceZone = {
  fulfillment_set_id: "fuset_1",
  fulfillment_set: { type: "shipping", location: { id: "sloc_1" } },
}

export const options = [
  {
    id: "so_flat",
    name: "Home delivery",
    price_type: "flat",
    provider_id: "manual_manual",
    shipping_profile_id: "sp_default",
    service_zone: serviceZone,
    calculated_price: { calculated_amount: 500 },
  },
  {
    id: "so_carrier",
    name: "Carrier",
    price_type: "calculated",
    provider_id: "carrier_carrier",
    shipping_profile_id: "sp_default",
    service_zone: serviceZone,
    data: { free_over: 4000 },
  },
]

/**
 * What the sales channel offers, per fulfillment set: the default and
 * furniture profiles are delivered; workshops are only picked up at the shop
 * (a pickup set), with a delivery option that is a return or hidden from the
 * store, neither of which delivers.
 */
export const deliverySets = [
  {
    id: "fuset_1",
    type: "shipping",
    service_zones: [
      {
        shipping_options: [
          { shipping_profile_id: "sp_default", rules: [] },
          {
            shipping_profile_id: "sp_furniture",
            rules: [{ attribute: "is_return", operator: "eq", value: "false" }],
          },
          {
            shipping_profile_id: "sp_workshops",
            rules: [{ attribute: "is_return", operator: "eq", value: "true" }],
          },
          {
            shipping_profile_id: "sp_workshops",
            rules: [{ attribute: "enabled_in_store", operator: "eq", value: "false" }],
          },
        ],
      },
    ],
  },
  {
    id: "fuset_pickup",
    type: "pickup",
    service_zones: [
      { shipping_options: [{ shipping_profile_id: "sp_workshops", rules: [] }] },
    ],
  },
]

export const line = (
  id: string,
  total: unknown,
  requiresShipping: boolean | null,
  profileId: string | null = "sp_default"
) => ({
  id,
  product_id: `prod_${id}`,
  quantity: 1,
  total,
  requires_shipping: requiresShipping,
  variant: {
    id: `variant_${id}`,
    manage_inventory: false,
    allow_backorder: false,
    inventory_items: [],
    product: {
      id: `prod_${id}`,
      shipping_profile: profileId ? { id: profileId } : null,
    },
  },
})

export const lamp = line("lamp", 2000, true)
export const giftCard = line("gift_card", 3000, false, null)
/** A workshop seat: it needs a pickup method, so it requires shipping, but it's never sent. */
export const workshop = line("workshop", 1900, true, "sp_workshops")

const sumOf = (items: { total: unknown }[]) =>
  items.reduce((sum, item) => sum + Number(item.total), 0)

export type Captured = {
  /** The entities read, in order. */
  entities: string[]
  cartFields: string[][]
  pricingContexts: Record<string, any>[]
  providerContexts: Record<string, any>[]
}

export const buildContainer = (
  items: any[],
  {
    salesChannelId = "sc_1" as string | null,
    /** The store's metadata; the store reads as none when left out. */
    storeMetadata = undefined as Record<string, unknown> | null | undefined,
  } = {}
) => {
  const captured: Captured = {
    entities: [],
    cartFields: [],
    pricingContexts: [],
    providerContexts: [],
  }

  const graph = jest.fn(async ({ entity, filters, fields }) => {
    captured.entities.push(entity)
    switch (entity) {
      case "cart":
        captured.cartFields.push(fields)
        return {
          data: [
            {
              id: "cart_1",
              sales_channel_id: salesChannelId,
              region_id: "reg_1",
              currency_code: "uyu",
              item_total: sumOf(items),
              total: sumOf(items),
              shipping_address: { country_code: "uy" },
              items,
            },
          ],
        }
      case "sales_channels":
        return {
          data: [
            {
              id: "sc_1",
              stock_locations: [
                {
                  id: "sloc_1",
                  name: "Warehouse",
                  fulfillment_sets: deliverySets,
                },
              ],
            },
          ],
        }
      case "shipping_options":
      case "shipping_option":
        return {
          data: options.filter(
            (option) => !filters?.id || [filters.id].flat().includes(option.id)
          ),
        }
      case "location_fulfillment_set":
        return {
          data: [
            {
              id: "lfs_1",
              stock_location_id: "sloc_1",
              fulfillment_set_id: "fuset_1",
            },
          ],
        }
      case "store":
        return {
          data:
            storeMetadata === undefined
              ? []
              : [{ id: "store_1", metadata: storeMetadata }],
        }
      case "stock_location":
        return { data: [{ id: "sloc_1", name: "Warehouse" }] }
      default:
        return { data: [] }
    }
  })

  const remoteQuery = jest.fn(async ({ variables }) => {
    if (variables.calculated_price) {
      captured.pricingContexts.push(variables.calculated_price.context)
    }

    const ids = [variables.id ?? variables.filters?.id].flat().filter(Boolean)

    return options.filter((option) => !ids.length || ids.includes(option.id))
  })

  const container = createContainer() as unknown as MedusaContainer
  container.register({
    [ContainerRegistrationKeys.QUERY]: asValue({ graph }),
    [ContainerRegistrationKeys.REMOTE_QUERY]: asValue(remoteQuery),
    [Modules.FULFILLMENT]: asValue({
      calculateShippingOptionsPrices: jest.fn(async (data: any[]) => {
        captured.providerContexts.push(...data.map(({ context }) => context))
        return data.map(() => ({
          calculated_amount: 1.5,
          is_calculated_price_tax_inclusive: false,
        }))
      }),
    }),
  })

  return { container, captured, graph }
}
