import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

/**
 * One save of a price list's prices has something that can't be done, a
 * variant with no prices: it is refused, and every sale price stays as it was.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("POST /admin/price-lists/:id/prices/batch: a refused save", () => {
      let region
      let product
      let small
      let large
      let priceList
      let storeHeaders

      beforeAll(async () => {
        const container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        const publishableKey = await generatePublishableKey(container)
        storeHeaders = generateStoreHeaders({ publishableKey })

        region = (
          await api.post(
            "/admin/regions",
            { name: "Uruguay", currency_code: "uyu", countries: ["uy"] },
            adminHeaders
          )
        ).data.region

        const salesChannel = (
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

        product = (
          await api.post(
            "/admin/products",
            {
              title: "Shirt",
              status: "published",
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["S", "L"] }],
              variants: [
                { size: "S", amount: 500 },
                { size: "L", amount: 700 },
              ].map(({ size, amount }) => ({
                title: size,
                manage_inventory: false,
                options: { Size: size },
                prices: [{ currency_code: "uyu", amount }],
              })),
            },
            adminHeaders
          )
        ).data.product
        ;[small, large] = ["S", "L"].map(
          (title) => product.variants.find((v) => v.title === title)!.id
        )

        priceList = (
          await api.post(
            "/admin/price-lists",
            {
              title: "Sale",
              description: "Sale",
              status: "active",
              type: "sale",
              prices: [
                { variant_id: small, currency_code: "uyu", amount: 400 },
                {
                  variant_id: small,
                  currency_code: "uyu",
                  amount: 390.5,
                  rules: { region_id: region.id },
                },
                { variant_id: small, currency_code: "usd", amount: 10 },
                {
                  variant_id: large,
                  currency_code: "uyu",
                  amount: 600,
                  max_quantity: 5,
                },
              ],
            },
            adminHeaders
          )
        ).data.price_list

        await dbUtils.snapshot()
      })

      // Every stored price, the ordinary ones included
      const storedPrices = async () => {
        const prices = await getContainer()
          .resolve(Modules.PRICING)
          .listPrices({}, { relations: ["price_rules"] })

        return prices
          .map((price) => ({
            id: price.id,
            price_set_id: price.price_set_id,
            price_list_id: price.price_list_id,
            currency_code: price.currency_code,
            amount: price.amount,
            min_quantity: price.min_quantity,
            max_quantity: price.max_quantity,
            rules_count: price.rules_count,
            rules: price.price_rules.map((r) => [
              r.attribute,
              r.operator,
              r.value,
            ]),
          }))
          .sort((a, b) => a.id.localeCompare(b.id))
      }

      const shopPrices = async () => {
        const { data } = await api.get(
          `/store/products/${product.id}?region_id=${region.id}&fields=*variants.calculated_price`,
          storeHeaders
        )
        return Object.fromEntries(
          data.product.variants.map((v) => [
            v.title,
            v.calculated_price.calculated_amount,
          ])
        )
      }

      const idOf = (prices, amount: number) =>
        prices.find((price) => price.amount === amount)!.id

      const savePrices = async (body) =>
        await api
          .post(
            `/admin/price-lists/${priceList.id}/prices/batch`,
            body,
            adminHeaders
          )
          .catch((e) => e.response)

      const isRefused = async (body) => {
        const before = await storedPrices()
        expect(before).toHaveLength(6)
        const shopBefore = await shopPrices()
        expect(shopBefore).toEqual({ S: 390.5, L: 600 })

        const response = await savePrices(body)

        expect(response.status).toEqual(400)
        expect(response.data.message).toEqual(
          "No price set exist for variants: variant_none"
        )
        expect(await storedPrices()).toEqual(before)
        expect(await shopPrices()).toEqual(shopBefore)
      }

      const cannotBeAdded = {
        variant_id: "variant_none",
        currency_code: "uyu",
        amount: 1,
      }
      const cannotBeUpdated = { id: "price_none", ...cannotBeAdded }

      it("keeps the prices it was changing", async () => {
        const before = await storedPrices()

        await isRefused({
          update: [
            { id: idOf(before, 400), variant_id: small, amount: 100 },
            // As the price list screen sends it
            {
              id: idOf(before, 390.5),
              variant_id: small,
              currency_code: "uyu",
              amount: 90,
              rules: { region_id: region.id },
            },
            {
              id: idOf(before, 600),
              variant_id: large,
              currency_code: "usd",
              amount: 80,
              min_quantity: 2,
              max_quantity: null,
              rules: { region_id: region.id },
            },
          ],
          create: [cannotBeAdded],
        })
      })

      it("leaves out the prices it was adding, and keeps the ones already there", async () => {
        await isRefused({
          create: [
            { variant_id: large, currency_code: "usd", amount: 20 },
            // Already in the list
            {
              variant_id: small,
              currency_code: "uyu",
              amount: 100,
              min_quantity: null,
              max_quantity: null,
              rules: { region_id: region.id },
            },
          ],
          update: [cannotBeUpdated],
        })
      })

      it("keeps the prices it was removing, changed or added again in the same save", async () => {
        const before = await storedPrices()

        await isRefused({
          update: [
            {
              id: idOf(before, 390.5),
              variant_id: small,
              amount: 90,
              rules: { region_id: "reg_other" },
            },
            { id: idOf(before, 600), variant_id: large, amount: 80 },
          ],
          delete: [idOf(before, 390.5), idOf(before, 400)],
          create: [cannotBeAdded],
        })
        await isRefused({
          create: [
            {
              variant_id: small,
              currency_code: "usd",
              amount: 9,
              min_quantity: null,
              max_quantity: null,
            },
          ],
          delete: [idOf(before, 10), idOf(before, 600)],
          update: [cannotBeUpdated],
        })
      })

      it("refuses a price that is in no price list, and says which", async () => {
        const before = await storedPrices()
        const ordinary = idOf(before, 500)

        const { status, data } = await savePrices({
          update: [{ id: ordinary, variant_id: small, amount: 1 }],
        })

        expect([status, data]).toEqual([
          400,
          {
            type: "invalid_data",
            message: `Price with id: ${ordinary} is not in a price list`,
          },
        ])
        expect(await storedPrices()).toEqual(before)
      })

      it("saves and answers with the prices when nothing is refused", async () => {
        const before = await storedPrices()

        const { status, data } = await savePrices({
          create: [{ variant_id: large, currency_code: "usd", amount: 20 }],
          update: [
            {
              id: idOf(before, 390.5),
              variant_id: small,
              currency_code: "uyu",
              amount: 380,
              rules: { region_id: region.id },
            },
          ],
          delete: [idOf(before, 400)],
        })

        expect(status).toEqual(200)
        expect(data).toEqual({
          created: [
            expect.objectContaining({
              currency_code: "usd",
              amount: 20,
              price_rules: [],
              price_set: expect.objectContaining({
                variant: expect.objectContaining({ id: large }),
              }),
            }),
          ],
          updated: [
            expect.objectContaining({
              id: idOf(before, 390.5),
              currency_code: "uyu",
              amount: 380,
              price_rules: [
                expect.objectContaining({
                  attribute: "region_id",
                  value: region.id,
                }),
              ],
              price_set: expect.objectContaining({
                variant: expect.objectContaining({ id: small }),
              }),
            }),
          ],
          deleted: {
            ids: [idOf(before, 400)],
            object: "price",
            deleted: true,
          },
        })
        expect(await storedPrices()).toEqual([
          ...before
            .filter((price) => price.amount !== 400)
            .map((price) =>
              price.amount === 390.5 ? { ...price, amount: 380 } : price
            ),
          expect.objectContaining({
            id: data.created[0].id,
            price_list_id: priceList.id,
            amount: 20,
          }),
        ])
        expect(await shopPrices()).toEqual({ S: 380, L: 600 })
      })
    })
  },
})
