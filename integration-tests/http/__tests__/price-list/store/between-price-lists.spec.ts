import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { createAuthenticatedCustomer } from "../../../../modules/helpers/create-authenticated-customer"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

/**
 * Pagly: a lamp of 18.900 is on public sale at 15.120, and the members' list
 * has it at 17.010. A member never pays more than a stranger, wherever the
 * price is worked out.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("a product on public sale that is also in a customer group's list", () => {
      let region
      let salesChannel
      let lamp
      let customer
      let stranger
      let member

      beforeAll(async () => {
        const container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        const publishableKey = await generatePublishableKey(container)
        stranger = generateStoreHeaders({ publishableKey })

        const created = await createAuthenticatedCustomer(api, stranger)
        customer = created.customer
        member = {
          headers: {
            ...stranger.headers,
            authorization: `Bearer ${created.jwt}`,
          },
        }

        region = (
          await api.post(
            "/admin/regions",
            { name: "Uruguay", currency_code: "uyu", countries: ["uy"] },
            adminHeaders
          )
        ).data.region
        salesChannel = (
          await api.post(
            "/admin/sales-channels",
            { name: "Online store" },
            adminHeaders
          )
        ).data.sales_channel
        await api.post(
          `/admin/api-keys/${publishableKey.id}/sales-channels`,
          { add: [salesChannel.id] },
          adminHeaders
        )
        lamp = (
          await api.post(
            "/admin/products",
            {
              title: "Lamp",
              status: "published",
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  manage_inventory: false,
                  options: { Size: "One" },
                  prices: [{ currency_code: "uyu", amount: 18900 }],
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        const group = (
          await api.post(
            "/admin/customer-groups",
            { name: "Members" },
            adminHeaders
          )
        ).data.customer_group
        await api.post(
          `/admin/customer-groups/${group.id}/customers`,
          { add: [customer.id] },
          adminHeaders
        )

        const list = (title, type, amount, rules = {}) =>
          api.post(
            "/admin/price-lists",
            {
              title,
              description: title,
              status: "active",
              type,
              rules,
              prices: [
                {
                  variant_id: lamp.variants[0].id,
                  currency_code: "uyu",
                  amount,
                },
              ],
            },
            adminHeaders
          )
        await list("Lamp 20% off", "sale", 15120)
        await list("Members 10%", "override", 17010, {
          "customer.groups.id": [group.id],
        })

        await dbUtils.snapshot()
      })

      const shown = async (headers) => {
        const query = `region_id=${region.id}&fields=*variants.calculated_price`
        const [page, listing] = await Promise.all([
          api.get(`/store/products/${lamp.id}?${query}`, headers),
          api.get(`/store/products?${query}`, headers),
        ])
        return [page.data.product, listing.data.products[0]].map(
          (product) => product.variants[0].calculated_price.calculated_amount
        )
      }

      const cartLine = async (headers) => {
        const { cart } = (
          await api.post(
            "/store/carts",
            { region_id: region.id, sales_channel_id: salesChannel.id },
            headers
          )
        ).data
        const added = await api.post(
          `/store/carts/${cart.id}/line-items`,
          { variant_id: lamp.variants[0].id, quantity: 1 },
          headers
        )
        return added.data.cart
      }

      it("shows both the sale on the product page and in the listing", async () => {
        expect(await shown(stranger)).toEqual([15120, 15120])
        expect(await shown(member)).toEqual([15120, 15120])
      })

      it("charges both the sale in the cart", async () => {
        expect((await cartLine(stranger)).items[0].unit_price).toBe(15120)
        expect((await cartLine(member)).items[0].unit_price).toBe(15120)
      })

      it("keeps the sale when a stranger's cart signs in as a member", async () => {
        const cart = await cartLine(stranger)
        const signedIn = await api.post(
          `/store/carts/${cart.id}/customer`,
          {},
          member
        )

        expect(signedIn.data.cart.items[0].unit_price).toBe(15120)
      })

      it("prices a member's draft order at the sale", async () => {
        const { draft_order } = (
          await api.post(
            "/admin/draft-orders",
            {
              customer_id: customer.id,
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              items: [{ variant_id: lamp.variants[0].id, quantity: 1 }],
            },
            adminHeaders
          )
        ).data

        expect(draft_order.items[0].unit_price).toBe(15120)
      })
    })
  },
})
