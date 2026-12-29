import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { comparePrices } from "../../../../../packages/admin/dashboard/src/routes/price-lists/common/utils"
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

      type Step = { amount: number; min?: number; max?: number }

      // A list with the first steps, saved with the others by the admin's own
      // grid: a step keeps its place, null is taken out, a further one is new.
      const saveInGrid = async (before: Step[], after: (Step | null)[]) => {
        const list = await createList(
          before.map(({ amount, min, max }) => ({
            currency_code: "uyu",
            amount,
            min_quantity: min,
            max_quantity: max,
          }))
        )
        const inGrid = (step: Step, place: number) => ({
          id: list.prices.find((one) => one.amount === before[place]?.amount)
            ?.id,
          variantId: variant,
          currencyCode: "uyu",
          amount: step.amount,
          minQuantity: step.min,
          maxQuantity: step.max,
        })
        const { pricesToCreate, pricesToUpdate, pricesToDelete } =
          comparePrices(
            before.map(inGrid),
            after.flatMap((step, place) => (step ? [inGrid(step, place)] : []))
          )
        await api.post(
          `/admin/price-lists/${list.id}/prices/batch`,
          {
            create: pricesToCreate,
            update: pricesToUpdate,
            delete: pricesToDelete,
          },
          adminHeaders
        )
        const { prices } = (
          await api.get(
            `/admin/price-lists/${list.id}?fields=*prices`,
            adminHeaders
          )
        ).data.price_list

        return prices
          .map(({ amount, min_quantity, max_quantity }) => ({
            amount,
            ...(min_quantity ? { min: min_quantity } : {}),
            ...(max_quantity ? { max: max_quantity } : {}),
          }))
          .sort((one, other) => (one.min ?? 0) - (other.min ?? 0))
      }

      it.each<[string, Step[], (Step | null)[]]>([
        [
          "two amounts",
          [{ amount: 2000 }, { amount: 1500, min: 10 }],
          [{ amount: 1900 }, { amount: 1400, min: 10 }],
        ],
        [
          "two amounts by quantity",
          [
            { amount: 1800, min: 5, max: 9 },
            { amount: 1500, min: 10 },
          ],
          [
            { amount: 1700, min: 5, max: 9 },
            { amount: 1400, min: 10 },
          ],
        ],
        [
          "three amounts",
          [
            { amount: 2000 },
            { amount: 1800, min: 5, max: 9 },
            { amount: 1500, min: 10 },
          ],
          [
            { amount: 1900 },
            { amount: 1700, min: 5, max: 9 },
            { amount: 1400, min: 10 },
          ],
        ],
        [
          "a swap",
          [
            { amount: 1800, min: 5 },
            { amount: 1500, min: 10 },
          ],
          [
            { amount: 1500, min: 5 },
            { amount: 1800, min: 10 },
          ],
        ],
        [
          "two amounts, one taken out and one added",
          [
            { amount: 2000 },
            { amount: 1800, min: 5 },
            { amount: 1500, min: 10 },
          ],
          [
            { amount: 1900 },
            null,
            { amount: 1400, min: 10 },
            { amount: 1200, min: 20 },
          ],
        ],
      ])("change together in one save: %s", async (_, before, after) => {
        expect(await saveInGrid(before, after)).toEqual(after.filter(Boolean))
      })

      it("move to other units in one save, though another one had them", async () => {
        const after = [
          { amount: 1800, min: 10 },
          { amount: 1500, min: 20 },
        ]

        expect(
          await saveInGrid(
            [
              { amount: 1800, min: 5 },
              { amount: 1500, min: 10 },
            ],
            after
          )
        ).toEqual(after)
        expect(await charged("uyu", stranger, [5, 9, 10, 19, 20])).toEqual([
          2400, 2400, 1800, 1800, 1500,
        ])
      })
    })
  },
})
