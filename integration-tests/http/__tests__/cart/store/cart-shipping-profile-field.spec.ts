import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductStatus } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

// Pagly: the storefront groups a mixed cart's shipping by each line's product
// shipping profile, read with `+items.product.shipping_profile.id`.
const PROFILE_FIELD = "%2Bitems.product.shipping_profile.id"

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("Store Carts API - line product shipping profile", () => {
      let storeHeaders
      let cart
      let region
      let salesChannel
      let defaultProfile
      let furnitureProfile
      let shirt
      let sofa
      let lamp

      const createProduct = async (title: string, profileId: string) =>
        (
          await api.post(
            "/admin/products",
            {
              title,
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: profileId,
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["S"] }],
              variants: [
                {
                  title: "S",
                  options: { Size: "S" },
                  manage_inventory: false,
                  prices: [{ amount: 1000, currency_code: "usd" }],
                },
              ],
            },
            adminHeaders
          )
        ).data.product

      const profileByProduct = (items: any[]) =>
        Object.fromEntries(
          items.map((item) => [
            item.product_id,
            item.product?.shipping_profile?.id,
          ])
        )

      beforeAll(async () => {
        const appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey })

        region = (
          await api.post(
            "/admin/regions",
            { name: "US", currency_code: "usd", countries: ["us"] },
            adminHeaders
          )
        ).data.region

        salesChannel = (
          await api.post(
            "/admin/sales-channels",
            { name: "Webshop" },
            adminHeaders
          )
        ).data.sales_channel

        defaultProfile = (
          await api.post(
            "/admin/shipping-profiles",
            { name: "default", type: "default" },
            adminHeaders
          )
        ).data.shipping_profile

        furnitureProfile = (
          await api.post(
            "/admin/shipping-profiles",
            { name: "Furniture", type: "custom" },
            adminHeaders
          )
        ).data.shipping_profile

        shirt = await createProduct("Shirt", defaultProfile.id)
        sofa = await createProduct("Sofa", furnitureProfile.id)
        lamp = await createProduct("Lamp", furnitureProfile.id)

        cart = (
          await api.post(
            "/store/carts",
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              items: [
                { variant_id: shirt.variants[0].id, quantity: 1 },
                { variant_id: sofa.variants[0].id, quantity: 1 },
              ],
            },
            storeHeaders
          )
        ).data.cart
      })

      it("returns each line's product shipping profile on a cart retrieve", async () => {
        const response = await api.get(
          `/store/carts/${cart.id}?fields=${PROFILE_FIELD}`,
          storeHeaders
        )

        expect(response.status).toEqual(200)
        expect(profileByProduct(response.data.cart.items)).toEqual({
          [shirt.id]: defaultProfile.id,
          [sofa.id]: furnitureProfile.id,
        })
      })

      it("returns each line's product shipping profile on a cart update", async () => {
        const response = await api.post(
          `/store/carts/${cart.id}?fields=${PROFILE_FIELD}`,
          { email: "buyer@example.com" },
          storeHeaders
        )

        expect(response.status).toEqual(200)
        expect(profileByProduct(response.data.cart.items)).toEqual({
          [shirt.id]: defaultProfile.id,
          [sofa.id]: furnitureProfile.id,
        })
      })

      it("returns each line's product shipping profile after adding a line", async () => {
        const response = await api.post(
          `/store/carts/${cart.id}/line-items?fields=${PROFILE_FIELD}`,
          { variant_id: lamp.variants[0].id, quantity: 1 },
          storeHeaders
        )

        expect(response.status).toEqual(200)
        expect(profileByProduct(response.data.cart.items)).toEqual({
          [shirt.id]: defaultProfile.id,
          [sofa.id]: furnitureProfile.id,
          [lamp.id]: furnitureProfile.id,
        })
      })
    })
  },
})
