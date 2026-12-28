import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { createSentOrder } from "../../fixtures/order"

jest.setTimeout(120000)

/**
 * A price in dollars with no rule for a region, in a region whose prices
 * include tax. Nobody said anything of the dollars. The price is what is paid
 * wherever it is read: the shop's page, the cart, and what is added to an
 * order later.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    const PRICE = 100
    let order
    let variantId: string
    let storeHeaders

    const setRegion = (is_tax_inclusive: boolean) =>
      api.post(
        `/admin/regions/${order.region_id}`,
        { is_tax_inclusive, countries: ["us"] },
        adminHeaders
      )

    /** What a unit of the line costs, tax included. */
    const paid = (lines) => {
      const line = lines.find((item) => item.variant_id === variantId)
      return { included: line.is_tax_inclusive, total: line.total }
    }

    beforeEach(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      const publishableKey = await generatePublishableKey(container)
      storeHeaders = generateStoreHeaders({ publishableKey })
      const sent = await createSentOrder({ api, container })
      order = (
        await api.get(
          `/admin/orders/${sent.order.id}?fields=id,region_id,sales_channel_id`,
          adminHeaders
        )
      ).data.order
      await api.post(
        `/admin/api-keys/${publishableKey.id}/sales-channels`,
        { add: [order.sales_channel_id] },
        adminHeaders
      )
      await api.post(
        "/admin/tax-regions",
        {
          country_code: "us",
          provider_id: "tp_system",
          default_tax_rate: { code: "default", rate: 22, name: "Tax" },
        },
        adminHeaders
      )

      const shippingProfile = (
        await api.post(
          "/admin/shipping-profiles",
          { name: "Later", type: "later" },
          adminHeaders
        )
      ).data.shipping_profile
      const product = (
        await api.post(
          "/admin/products",
          {
            title: "Added later",
            status: "published",
            shipping_profile_id: shippingProfile.id,
            sales_channels: [{ id: order.sales_channel_id }],
            options: [{ title: "size", values: ["one"] }],
            variants: [
              {
                title: "one",
                manage_inventory: false,
                options: { size: "one" },
                prices: [{ currency_code: "usd", amount: PRICE }],
              },
            ],
          },
          adminHeaders
        )
      ).data.product
      variantId = product.variants[0].id

      const { price_preferences } = (
        await api.get(
          "/admin/price-preferences?attribute=currency_code&value=usd",
          adminHeaders
        )
      ).data
      if (price_preferences.length) {
        await api.delete(
          `/admin/price-preferences/${price_preferences[0].id}`,
          adminHeaders
        )
      }
    })

    const cartLine = async () => {
      const { cart } = (
        await api.post(
          "/store/carts?fields=%2Bitems.total",
          {
            region_id: order.region_id,
            currency_code: "usd",
            sales_channel_id: order.sales_channel_id,
            shipping_address: { country_code: "us" },
            items: [{ variant_id: variantId, quantity: 1 }],
          },
          storeHeaders
        )
      ).data
      return paid(cart.items)
    }

    const editLine = async () => {
      await api.post("/admin/order-edits", { order_id: order.id }, adminHeaders)
      const { order_preview } = (
        await api.post(
          `/admin/order-edits/${order.id}/items`,
          { items: [{ variant_id: variantId, quantity: 1 }] },
          adminHeaders
        )
      ).data
      return paid(order_preview.items)
    }

    const exchangeLine = async () => {
      const { exchange } = (
        await api.post(
          "/admin/exchanges",
          { order_id: order.id },
          adminHeaders
        )
      ).data
      const { order_preview } = (
        await api.post(
          `/admin/exchanges/${exchange.id}/outbound/items`,
          { items: [{ variant_id: variantId, quantity: 1 }] },
          adminHeaders
        )
      ).data
      return paid(order_preview.items)
    }

    const draftLine = async () => {
      const { draft_order } = (
        await api.post(
          "/admin/draft-orders",
          {
            email: "shopper@example.com",
            region_id: order.region_id,
            sales_channel_id: order.sales_channel_id,
            shipping_address: { country_code: "us" },
            items: [{ variant_id: variantId, quantity: 1 }],
          },
          adminHeaders
        )
      ).data
      return paid(
        (
          await api.get(
            `/admin/draft-orders/${draft_order.id}?fields=*items`,
            adminHeaders
          )
        ).data.draft_order.items
      )
    }

    const lines = {
      "a cart": cartLine,
      "an order edit": editLine,
      "an exchange": exchangeLine,
      "a draft order": draftLine,
    }

    describe("in a region whose prices include tax", () => {
      beforeEach(() => setRegion(true))

      it.each(Object.keys(lines))("%s charges the price itself", async (at) => {
        expect(await lines[at]()).toEqual({ included: true, total: PRICE })
      })

      it("the shop's page says the tax is in", async () => {
        const { products } = (
          await api.get(
            `/store/products?region_id=${order.region_id}&country_code=us&fields=*variants.calculated_price`,
            storeHeaders
          )
        ).data
        const { calculated_price } = products
          .flatMap((product) => product.variants)
          .find((variant) => variant.id === variantId)
        expect(calculated_price).toMatchObject({
          is_calculated_price_tax_inclusive: true,
          calculated_amount_with_tax: PRICE,
        })
      })
    })

    describe("in a region whose prices don't include tax", () => {
      beforeEach(() => setRegion(false))

      it.each(Object.keys(lines))("%s adds the tax", async (at) => {
        expect(await lines[at]()).toEqual({ included: false, total: 122 })
      })
    })
  },
})
