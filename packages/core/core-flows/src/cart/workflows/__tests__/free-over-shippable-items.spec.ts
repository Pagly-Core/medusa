import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { calculateShippingOptionsPricesWorkflow } from "../../../fulfillment/workflows/calculate-shipping-options-prices"
import { listShippingOptionsForCartWorkflow } from "../list-shipping-options-for-cart"
import { listShippingOptionsForCartWithPricingWorkflow } from "../list-shipping-options-for-cart-with-pricing"

/**
 * A free-over price rule (`item_total gte X`) and a carrier's free-over
 * threshold read `item_total` from the pricing context. It must be the total
 * of the lines that ship: a lamp that ships (2.000) and a gift card that
 * doesn't (3.000) count 2.000, not the cart's 5.000.
 */

const serviceZone = {
  fulfillment_set_id: "fuset_1",
  fulfillment_set: { type: "shipping", location: { id: "sloc_1" } },
}

const options = [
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

const line = (
  id: string,
  total: unknown,
  requiresShipping: boolean | null,
  profileId: string | null = "sp_default"
) => ({
  id,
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

const lamp = line("lamp", 2000, true)
const giftCard = line("gift_card", 3000, false, null)

const sumOf = (items: { total: unknown }[]) =>
  items.reduce((sum, item) => sum + Number(item.total), 0)

type Captured = {
  cartFields: string[][]
  pricingContexts: Record<string, any>[]
  providerContexts: Record<string, any>[]
}

const buildContainer = (items: any[]) => {
  const captured: Captured = {
    cartFields: [],
    pricingContexts: [],
    providerContexts: [],
  }

  const graph = jest.fn(async ({ entity, filters, fields }) => {
    switch (entity) {
      case "cart":
        captured.cartFields.push(fields)
        return {
          data: [
            {
              id: "cart_1",
              sales_channel_id: "sc_1",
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
              stock_locations: [
                {
                  id: "sloc_1",
                  name: "Warehouse",
                  fulfillment_sets: [{ id: "fuset_1" }],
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

  return { container, captured }
}

describe("free shipping over an amount counts only the items that ship", () => {
  describe("listShippingOptionsForCartWorkflow", () => {
    it("prices the options with the items total of the lines that ship", async () => {
      const { container, captured } = buildContainer([lamp, giftCard])

      await listShippingOptionsForCartWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      expect(captured.pricingContexts).toHaveLength(1)
      expect(captured.pricingContexts[0].item_total).toEqual(2000)
    })

    it("counts nothing when nothing in the cart ships", async () => {
      const { container, captured } = buildContainer([
        giftCard,
        line("gift_card_2", 3000, false, null),
      ])

      await listShippingOptionsForCartWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      expect(captured.pricingContexts[0].item_total).toEqual(0)
    })
  })

  describe("listShippingOptionsForCartWithPricingWorkflow", () => {
    it("prices flat options and asks carriers with the items total of the lines that ship", async () => {
      const { container, captured } = buildContainer([lamp, giftCard])

      await listShippingOptionsForCartWithPricingWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      const flatContexts = captured.pricingContexts.filter(Boolean)
      expect(flatContexts).toHaveLength(1)
      expect(flatContexts[0].item_total).toEqual(2000)

      expect(captured.providerContexts).toHaveLength(1)
      expect(captured.providerContexts[0].item_total).toEqual(2000)
    })
  })

  describe("a cart with items of several shipping profiles", () => {
    // Decision 12 counts every item that ships: a furniture sofa counts toward
    // the threshold of the default profile's options too, while a carrier is
    // still given only the items it ships.
    const sofa = line("sofa", 60000, true, "sp_furniture")
    const candle = line("candle", 1000, true)

    it("counts the items that ship of every profile, and gives a carrier only its own", async () => {
      const { container, captured } = buildContainer([sofa, candle, giftCard])

      await listShippingOptionsForCartWithPricingWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      expect(captured.pricingContexts[0].item_total).toEqual(61000)
      expect(captured.providerContexts[0].item_total).toEqual(61000)
      expect(
        captured.providerContexts[0].items.map((item) => item.id)
      ).toEqual(["candle"])
    })

    it("counts them the same in the options list and before a pick", async () => {
      const list = buildContainer([sofa, candle, giftCard])
      await listShippingOptionsForCartWorkflow(list.container).run({
        input: { cart_id: "cart_1" },
      })
      expect(list.captured.pricingContexts[0].item_total).toEqual(61000)

      const pick = buildContainer([sofa, candle, giftCard])
      await calculateShippingOptionsPricesWorkflow(pick.container).run({
        input: {
          cart_id: "cart_1",
          shipping_options: [{ id: "so_carrier", data: {} }],
        },
      })
      expect(pick.captured.providerContexts[0].item_total).toEqual(61000)
    })
  })

  describe("calculateShippingOptionsPricesWorkflow", () => {
    it("asks the carrier with the items total of the lines that ship", async () => {
      const { container, captured } = buildContainer([lamp, giftCard])

      await calculateShippingOptionsPricesWorkflow(container).run({
        input: {
          cart_id: "cart_1",
          shipping_options: [{ id: "so_carrier", data: {} }],
        },
      })

      // Without the cart's totals the lines come back without theirs.
      expect(captured.cartFields).toHaveLength(1)
      expect(captured.cartFields[0]).toEqual(
        expect.arrayContaining(["item_total"])
      )
      expect(captured.providerContexts).toHaveLength(1)
      expect(captured.providerContexts[0].item_total).toEqual(2000)
    })
  })
})
