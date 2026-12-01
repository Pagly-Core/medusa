import { MedusaContainer } from "@medusajs/framework"
import { asValue, createContainer } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { listShippingOptionsForCartWorkflow } from "../list-shipping-options-for-cart"
import { listShippingOptionsForCartWithPricingWorkflow } from "../list-shipping-options-for-cart-with-pricing"

/**
 * A store with two shipping profiles in the same zone: the default one (home
 * delivery) and a furniture one. A cart must only be offered the options of
 * the profiles its shippable items belong to.
 */

const stockLocation = {
  id: "sloc_1",
  name: "Warehouse",
  address: { id: "laddr_1", address_1: "Street 1", country_code: "uy" },
  fulfillment_sets: [{ id: "fuset_1" }],
}

const serviceZone = {
  fulfillment_set_id: "fuset_1",
  fulfillment_set: { type: "shipping", location: { id: "sloc_1" } },
}

const allOptions = [
  {
    id: "so_home",
    name: "Home delivery",
    price_type: "flat",
    shipping_profile_id: "sp_default",
    service_zone: serviceZone,
    calculated_price: { calculated_amount: 0 },
  },
  {
    id: "so_furniture",
    name: "Furniture delivery",
    price_type: "flat",
    shipping_profile_id: "sp_furniture",
    service_zone: serviceZone,
    calculated_price: { calculated_amount: 1900 },
  },
]

const asList = (value: unknown): unknown[] | undefined => {
  if (value === undefined || value === null) {
    return undefined
  }
  return Array.isArray(value) ? value : [value]
}

/**
 * Applies the filters the fulfillment module would apply for the fields under
 * test (option ids and shipping profile ids).
 */
const filterOptions = (filters: Record<string, any> = {}, ids?: unknown) => {
  const idList = asList(ids) ?? asList(filters.id)
  const profileList = asList(filters.shipping_profile_id)

  return allOptions.filter(
    (option) =>
      (!idList || idList.includes(option.id)) &&
      (!profileList || profileList.includes(option.shipping_profile_id))
  )
}

const item = (
  id: string,
  profileId: string | null,
  requiresShipping = true
) => ({
  id,
  quantity: 1,
  // The cart is read with its totals, so each line comes with its own.
  total: 1000,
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

const blanket = item("blanket", "sp_default")
const candle = item("candle", "sp_default")
const sofa = item("sofa", "sp_furniture")

let cartFieldsRequested: string[] = []

const buildContainer = (items: any[]) => {
  const graph = jest.fn(async ({ entity, filters, fields }) => {
    switch (entity) {
      case "cart":
        cartFieldsRequested = fields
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
        return { data: [{ stock_locations: [stockLocation] }] }
      case "shipping_options":
        return { data: filterOptions(filters) }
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

const optionIds = (result: any[]) => result.map((option) => option.id).sort()

describe.each([
  [
    "listShippingOptionsForCartWorkflow",
    (container: MedusaContainer, isReturn = false) =>
      listShippingOptionsForCartWorkflow(container).run({
        input: { cart_id: "cart_1", is_return: isReturn },
      }),
  ],
  [
    "listShippingOptionsForCartWithPricingWorkflow",
    (container: MedusaContainer, isReturn = false) =>
      listShippingOptionsForCartWithPricingWorkflow(container).run({
        input: { cart_id: "cart_1", is_return: isReturn },
      }),
  ],
])("%s: shipping options by the cart's shipping profiles", (_, run) => {
  it("reads the fields the profile filter needs from the cart", async () => {
    await run(buildContainer([sofa]))

    // Without these the items come back with no profile and the filter
    // silently turns off.
    expect(cartFieldsRequested).toEqual(
      expect.arrayContaining(["items.variant.product.shipping_profile.id"])
    )
    expect(
      cartFieldsRequested.some(
        (field) => field === "items.*" || field === "items.requires_shipping"
      )
    ).toBe(true)
  })

  it("doesn't filter return options by the cart's shipping profiles", async () => {
    const { result } = await run(buildContainer([sofa]), true)

    expect(optionIds(result)).toEqual(["so_furniture", "so_home"])
  })

  it("offers only the default profile's options to a cart of default-profile items", async () => {
    const { result } = await run(buildContainer([blanket, candle]))

    expect(optionIds(result)).toEqual(["so_home"])
  })

  it("offers only the furniture profile's options to a furniture-only cart", async () => {
    const { result } = await run(buildContainer([sofa]))

    expect(optionIds(result)).toEqual(["so_furniture"])
  })

  it("offers the options of every profile in a mixed cart", async () => {
    const { result } = await run(buildContainer([blanket, sofa]))

    expect(optionIds(result)).toEqual(["so_furniture", "so_home"])
  })

  it("ignores items that don't require shipping when collecting profiles", async () => {
    const giftCard = item("gift_card", "sp_default", false)

    const { result } = await run(buildContainer([sofa, giftCard]))

    expect(optionIds(result)).toEqual(["so_furniture"])
  })

  it("keeps every option when no shippable item has a shipping profile", async () => {
    const unprofiled = item("unprofiled", null)
    const giftCard = item("gift_card", "sp_default", false)

    const { result: empty } = await run(buildContainer([]))
    const { result: noProfiles } = await run(
      buildContainer([unprofiled, giftCard])
    )

    expect(optionIds(empty)).toEqual(["so_furniture", "so_home"])
    expect(optionIds(noProfiles)).toEqual(["so_furniture", "so_home"])
  })
})
