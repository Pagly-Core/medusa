import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductStatus } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

// Pagly: the storefront says why a code on the cart takes nothing off. It
// needs to know whether the code is for the shipping, and whether it waits
// for the shopper's email.
const FIELDS = [
  "promotions.application_method.target_type",
  "promotions.campaign.budget.attribute",
]
  .map((field) => `%2B${field}`)
  .join(",")

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("Store Carts API - what a cart says of its codes", () => {
      it("says what a code discounts and what its budget counts by, and nothing else of the campaign", async () => {
        const appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)
        const storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(appContainer),
        })
        const post = async (path: string, body: unknown) =>
          (await api.post(`/admin/${path}`, body, adminHeaders)).data

        const { region } = await post("regions", {
          name: "US",
          currency_code: "usd",
          countries: ["us"],
        })
        const { sales_channel } = await post("sales-channels", {
          name: "Webshop",
        })
        const { shipping_profile } = await post("shipping-profiles", {
          name: "default",
          type: "default",
        })
        const { product } = await post("products", {
          title: "Shirt",
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shipping_profile.id,
          sales_channels: [{ id: sales_channel.id }],
          options: [{ title: "Size", values: ["S"] }],
          variants: [
            {
              title: "S",
              options: { Size: "S" },
              manage_inventory: false,
              prices: [{ amount: 1000, currency_code: "usd" }],
            },
          ],
        })
        await post("promotions", {
          code: "ONCE_EACH",
          type: "standard",
          status: "active",
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 10,
          },
          campaign: {
            name: "Once each",
            campaign_identifier: "once-each",
            budget: {
              type: "use_by_attribute",
              attribute: "customer_email",
              limit: 1,
            },
          },
        })
        const { cart } = (
          await api.post(
            "/store/carts",
            {
              region_id: region.id,
              sales_channel_id: sales_channel.id,
              items: [{ variant_id: product.variants[0].id, quantity: 1 }],
            },
            storeHeaders
          )
        ).data

        const response = await api.post(
          `/store/carts/${cart.id}/promotions?fields=${FIELDS}`,
          { promo_codes: ["ONCE_EACH"] },
          storeHeaders
        )

        expect(response.data.cart.promotions).toEqual([
          expect.objectContaining({
            code: "ONCE_EACH",
            application_method: expect.objectContaining({
              target_type: "items",
            }),
          }),
        ])
        const [{ campaign }] = response.data.cart.promotions
        expect(campaign.budget.attribute).toEqual("customer_email")
        // How much is left, or spent, is the merchant's.
        expect(campaign).not.toHaveProperty("name")
        expect(campaign.budget).not.toHaveProperty("limit")
        expect(campaign.budget).not.toHaveProperty("used")
      })
    })
  },
})
