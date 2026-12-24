import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

/**
 * One save of a product's variants changes prices and adds a variant whose
 * options are taken: it is refused, and every price stays as it was.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("POST /admin/products/:id/variants/batch: a refused save", () => {
      let region
      let priceList
      let product
      let small
      let medium
      let large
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
              options: [{ title: "Size", values: ["S", "M", "L"] }],
              variants: [
                {
                  title: "S",
                  manage_inventory: false,
                  options: { Size: "S" },
                  prices: [
                    { currency_code: "uyu", amount: 500 },
                    { currency_code: "usd", amount: 12.5 },
                    {
                      currency_code: "uyu",
                      amount: 450,
                      rules: { region_id: region.id },
                    },
                  ],
                },
                {
                  title: "M",
                  manage_inventory: false,
                  options: { Size: "M" },
                  prices: [{ currency_code: "uyu", amount: 700 }],
                },
                {
                  title: "L",
                  manage_inventory: false,
                  options: { Size: "L" },
                  prices: [],
                },
              ],
            },
            adminHeaders
          )
        ).data.product
        ;[small, medium, large] = ["S", "M", "L"].map(
          (title) => product.variants.find((v) => v.title === title)!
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
                { variant_id: medium.id, currency_code: "uyu", amount: 600 },
              ],
            },
            adminHeaders
          )
        ).data.price_list

        await dbUtils.snapshot()
      })

      // Every price stored for a variant, the ones on sale included
      const pricesOf = async (variant) => {
        const container = getContainer()
        const {
          data: [{ price_set }],
        } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_variant",
          fields: ["price_set.id"],
          filters: { id: variant.id },
        })
        const prices = await container
          .resolve(Modules.PRICING)
          .listPrices(
            { price_set_id: [price_set.id] },
            { relations: ["price_rules"] }
          )

        return prices
          .map((price) => ({
            id: price.id,
            amount: price.amount,
            currency_code: price.currency_code,
            min_quantity: price.min_quantity,
            max_quantity: price.max_quantity,
            price_list_id: price.price_list_id,
            rules_count: price.rules_count,
            rules: price.price_rules.map((r) => [
              r.attribute,
              r.operator,
              r.value,
            ]),
          }))
          .sort((a, b) => a.id.localeCompare(b.id))
      }

      const everything = async () => ({
        small: await pricesOf(small),
        medium: await pricesOf(medium),
        large: await pricesOf(large),
      })

      const shopPrices = async () => {
        const { data } = await api.get(
          `/store/products/${product.id}?region_id=${region.id}&fields=*variants.calculated_price`,
          storeHeaders
        )
        return Object.fromEntries(
          data.product.variants.map((v) => [
            v.title,
            v.calculated_price?.calculated_amount ?? null,
          ])
        )
      }

      // Its size is taken, so the whole save is refused
      const takenVariant = {
        title: "Another S",
        options: { Size: "S" },
        prices: [{ currency_code: "uyu", amount: 1 }],
      }

      const saveVariants = async (body) =>
        await api
          .post(
            `/admin/products/${product.id}/variants/batch`,
            body,
            adminHeaders
          )
          .catch((e) => e.response)

      const changedPrices = (prices) =>
        prices
          .filter((price) => !price.price_list_id)
          .map(({ id, currency_code, amount, rules_count }) => ({
            id,
            currency_code,
            amount: amount + 1,
            ...(rules_count ? { rules: { region_id: region.id } } : {}),
          }))

      it("keeps the prices of every variant of the save, and what the shop charges", async () => {
        const before = await everything()
        const shopBefore = await shopPrices()
        expect(shopBefore).toEqual({ S: 450, M: 600, L: null })

        const response = await saveVariants({
          update: [
            { id: small.id, prices: changedPrices(before.small) },
            { id: medium.id, prices: changedPrices(before.medium) },
            {
              id: large.id,
              prices: [{ currency_code: "uyu", amount: 900 }],
            },
          ],
          create: [takenVariant],
        })

        expect(response.status).toEqual(400)
        expect(await everything()).toEqual(before)
        expect(await shopPrices()).toEqual(shopBefore)
        expect(before.small).toHaveLength(3)
        expect(before.medium).toEqual([
          expect.objectContaining({ amount: 700, price_list_id: null }),
          expect.objectContaining({ amount: 600, price_list_id: priceList.id }),
        ])
      })

      it("brings back a price the save dropped and leaves out one it added", async () => {
        const before = await everything()

        const response = await saveVariants({
          update: [
            {
              id: small.id,
              prices: [{ currency_code: "eur", amount: 10 }],
            },
            // No prices in this one
            { id: medium.id, title: "Medium" },
          ],
          create: [takenVariant],
        })

        expect(response.status).toEqual(400)
        expect(await everything()).toEqual(before)
      })

      it("saves the new prices when nothing is refused", async () => {
        const before = await everything()

        const response = await saveVariants({
          update: [
            { id: small.id, prices: changedPrices(before.small) },
            { id: medium.id, title: "Medium" },
          ],
        })

        expect(response.status).toEqual(200)
        expect(await everything()).toEqual({
          ...before,
          small: before.small.map((p) => ({ ...p, amount: p.amount + 1 })),
        })
        expect(await shopPrices()).toEqual({ S: 451, Medium: 600, L: null })
      })
    })
  },
})
