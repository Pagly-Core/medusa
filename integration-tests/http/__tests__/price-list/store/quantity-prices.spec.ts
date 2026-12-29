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
 * Pagly: a lamp of 2.400 costs 1.500 from 10 units in a price list. The admin's
 * price grid kept the 10 as a rule of the price, which no cart matches, so
 * nobody was ever charged the 1.500. What it sends now is what a cart reads.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("a price list's prices by quantity", () => {
      const regions: Record<string, any> = {}
      let salesChannel
      let variant
      let group
      let stranger
      let member

      beforeAll(async () => {
        const container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        const publishableKey = await generatePublishableKey(container)
        stranger = generateStoreHeaders({ publishableKey })

        const { customer, jwt } = await createAuthenticatedCustomer(
          api,
          stranger
        )
        member = {
          headers: { ...stranger.headers, authorization: `Bearer ${jwt}` },
        }

        const create = async (path, body) =>
          Object.values((await api.post(path, body, adminHeaders)).data)[0]

        regions.uyu = await create("/admin/regions", {
          name: "Uruguay",
          currency_code: "uyu",
          countries: ["uy"],
        })
        regions.usd = await create("/admin/regions", {
          name: "Panama",
          currency_code: "usd",
          countries: ["pa"],
        })
        salesChannel = await create("/admin/sales-channels", {
          name: "Online store",
        })
        await api.post(
          `/admin/api-keys/${publishableKey.id}/sales-channels`,
          { add: [salesChannel.id] },
          adminHeaders
        )
        const lamp: any = await create("/admin/products", {
          title: "Lamp",
          status: "published",
          sales_channels: [{ id: salesChannel.id }],
          options: [{ title: "Size", values: ["One"] }],
          variants: [
            {
              title: "One",
              manage_inventory: false,
              options: { Size: "One" },
              prices: [
                { currency_code: "uyu", amount: 2400 },
                { currency_code: "usd", amount: 60 },
              ],
            },
          ],
        })
        variant = lamp.variants[0].id
        group = await create("/admin/customer-groups", { name: "Members" })
        await api.post(
          `/admin/customer-groups/${group.id}/customers`,
          { add: [customer.id] },
          adminHeaders
        )

        await dbUtils.snapshot()
      })

      const createList = async (prices, rules = {}) => {
        const { price_list } = (
          await api.post(
            "/admin/price-lists",
            {
              title: "Wholesale",
              description: "Wholesale",
              status: "active",
              type: "override",
              rules,
              prices: prices.map((price) => ({
                variant_id: variant,
                ...price,
              })),
            },
            adminHeaders
          )
        ).data

        // As the admin's grid asks for it.
        return (
          await api.get(
            `/admin/price-lists/${price_list.id}?fields=type,*prices,prices.price_set.variant.id,prices.price_rules.attribute,prices.price_rules.value`,
            adminHeaders
          )
        ).data.price_list
      }

      /** What each unit costs in a cart with 9, 10 and 11 of them, or as many as asked. */
      const charged = async (
        currency: string,
        headers,
        units: number[] = [9, 10, 11]
      ) => {
        const amounts: number[] = []
        for (const quantity of units) {
          const { cart } = (
            await api.post(
              "/store/carts",
              {
                region_id: regions[currency].id,
                sales_channel_id: salesChannel.id,
              },
              headers
            )
          ).data
          const added = await api.post(
            `/store/carts/${cart.id}/line-items`,
            { variant_id: variant, quantity },
            headers
          )
          amounts.push(added.data.cart.items[0].unit_price)
        }
        return amounts
      }

      it("are charged from the units they are for, in pesos and in dollars", async () => {
        await createList([
          { currency_code: "uyu", amount: 1500, min_quantity: 10 },
          { currency_code: "usd", amount: 40, min_quantity: 10 },
        ])

        expect(await charged("uyu", stranger)).toEqual([2400, 1500, 1500])
        expect(await charged("usd", stranger)).toEqual([60, 40, 40])
      })

      it("are charged to the list's customer group alone", async () => {
        await createList(
          [
            { currency_code: "uyu", amount: 1500, min_quantity: 10 },
            { currency_code: "usd", amount: 40, min_quantity: 10 },
          ],
          { "customer.groups.id": [group.id] }
        )

        expect(await charged("uyu", member)).toEqual([2400, 1500, 1500])
        expect(await charged("usd", member)).toEqual([60, 40, 40])
        expect(await charged("uyu", stranger)).toEqual([2400, 2400, 2400])
      })

      it("are charged up to the units they are for, and to their region", async () => {
        await createList([
          {
            currency_code: "uyu",
            amount: 1500,
            min_quantity: 10,
            max_quantity: 10,
            rules: { region_id: regions.uyu.id },
          },
        ])

        expect(await charged("uyu", stranger)).toEqual([2400, 1500, 2400])
      })

      it("are never charged when their units are a rule, until the list is saved again", async () => {
        const list = await createList([
          { currency_code: "uyu", amount: 2000 },
          { currency_code: "uyu", amount: 1500, rules: { min_quantity: "10" } },
        ])
        expect(await charged("uyu", stranger)).toEqual([2000, 2000, 2000])

        const ruled = list.prices.find((price) => price.rules?.min_quantity)
        await api.post(
          `/admin/price-lists/${list.id}/prices/batch`,
          {
            create: [
              {
                variant_id: variant,
                currency_code: "uyu",
                amount: 1500,
                min_quantity: 10,
              },
            ],
            update: [],
            delete: [ruled.id],
          },
          adminHeaders
        )

        expect(await charged("uyu", stranger)).toEqual([2000, 1500, 1500])
      })

      it("move to other units in one save, though another one had them", async () => {
        const list = await createList([
          { currency_code: "uyu", amount: 1800, min_quantity: 5 },
          { currency_code: "uyu", amount: 1500, min_quantity: 10 },
        ])
        const idOf = (amount) =>
          list.prices.find((price) => price.amount === amount).id

        await api.post(
          `/admin/price-lists/${list.id}/prices/batch`,
          {
            create: [
              {
                variant_id: variant,
                currency_code: "uyu",
                amount: 1500,
                min_quantity: 20,
              },
            ],
            update: [
              {
                id: idOf(1500),
                variant_id: variant,
                currency_code: "uyu",
                amount: 1800,
              },
            ],
            delete: [idOf(1800)],
          },
          adminHeaders
        )

        expect(await charged("uyu", stranger, [5, 9, 10, 19, 20])).toEqual([
          2400, 2400, 1800, 1800, 1500,
        ])
      })
    })
  },
})
