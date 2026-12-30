import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductStatus } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const env = {}
const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

const itemTotal = (operator: string, value: number) => ({
  attribute: "item_total",
  operator,
  value,
})

const UP_TO_4000 = {
  currency_code: "uyu",
  amount: 250,
  rules: [itemTotal("lte", 4000)],
}
const FROM_4001 = {
  currency_code: "uyu",
  amount: 150,
  rules: [itemTotal("gte", 4001)],
}
const FREE_FROM_4000 = {
  currency_code: "uyu",
  amount: 0,
  rules: [itemTotal("gte", 4000)],
}

/**
 * A store charges 250 for orders up to 4.000 and 150 from 4.001, then makes
 * shipping free from 4.000. The first price and the free one share the 4.000
 * with another operator: both stay, so an order of 3.500 still has a price.
 */
medusaIntegrationTestRunner({
  env,
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Store: shipping prices that share a limit", () => {
      let region
      let salesChannel
      let book
      let storeHeaders
      let optionInput

      beforeAll(async () => {
        const appContainer = getContainer()
        const publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey })

        await createAdminUser(dbConnection, adminHeaders, appContainer)

        region = (
          await api.post(
            "/admin/regions",
            { name: "Uruguay", currency_code: "uyu", countries: ["uy"] },
            adminHeaders
          )
        ).data.region

        const shippingProfile = (
          await api.post(
            `/admin/shipping-profiles`,
            { name: "Default", type: "default" },
            adminHeaders
          )
        ).data.shipping_profile

        salesChannel = (
          await api.post(
            "/admin/sales-channels",
            { name: "Online store" },
            adminHeaders
          )
        ).data.sales_channel

        book = (
          await api.post(
            "/admin/products",
            {
              title: "Book",
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: shippingProfile.id,
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  manage_inventory: false,
                  prices: [{ currency_code: "uyu", amount: 500 }],
                  options: { Size: "One" },
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        const stockLocation = (
          await api.post(
            `/admin/stock-locations`,
            { name: "Warehouse" },
            adminHeaders
          )
        ).data.stock_location

        await api.post(
          `/admin/stock-locations/${stockLocation.id}/sales-channels`,
          { add: [salesChannel.id] },
          adminHeaders
        )

        const [set] = (
          await api.post(
            `/admin/stock-locations/${stockLocation.id}/fulfillment-sets?fields=*fulfillment_sets`,
            { name: "Shipping", type: "shipping" },
            adminHeaders
          )
        ).data.stock_location.fulfillment_sets

        const [zone] = (
          await api.post(
            `/admin/fulfillment-sets/${set.id}/service-zones`,
            {
              name: "Uruguay",
              geo_zones: [{ type: "country", country_code: "uy" }],
            },
            adminHeaders
          )
        ).data.fulfillment_set.service_zones

        await api.post(
          `/admin/stock-locations/${stockLocation.id}/fulfillment-providers`,
          { add: ["manual_test-provider"] },
          adminHeaders
        )

        optionInput = {
          name: "Home delivery",
          service_zone_id: zone.id,
          shipping_profile_id: shippingProfile.id,
          provider_id: "manual_test-provider",
          price_type: "flat",
          type: { label: "Standard", description: "Standard", code: "standard" },
          rules: [],
        }

        await dbUtils.snapshot()
      })

      const createOption = async (prices) =>
        (
          await api.post(
            `/admin/shipping-options`,
            { ...optionInput, prices },
            adminHeaders
          )
        ).data.shipping_option

      const savePrices = async (optionId: string, prices) =>
        await api.post(
          `/admin/shipping-options/${optionId}`,
          { prices },
          adminHeaders
        )

      /** The option's prices as the admin reads them, dearest first. */
      const pricesOf = async (optionId: string) => {
        const { shipping_option } = (
          await api.get(
            `/admin/shipping-options/${optionId}?fields=*prices,*prices.price_rules`,
            adminHeaders
          )
        ).data

        return shipping_option.prices.sort((a, b) => b.amount - a.amount)
      }

      const said = (prices) =>
        prices.map(
          ({ amount, price_rules: [rule] }) =>
            `${amount} when ${rule.attribute} ${rule.operator} ${rule.value}`
        )

      /** A stored price as free shipping sends it back: with its id and its rules. */
      const kept = ({ id, currency_code, amount, price_rules }) => ({
        id,
        currency_code,
        amount,
        rules: price_rules.map(({ attribute, operator, value }) => ({
          attribute,
          operator,
          value: Number(value),
        })),
      })

      const createCart = async (total: number) => {
        const cart = (
          await api.post(
            `/store/carts`,
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              currency_code: "uyu",
              email: "shopper@example.com",
              shipping_address: { country_code: "uy" },
              items: [
                { variant_id: book.variants[0].id, quantity: total / 500 },
              ],
            },
            storeHeaders
          )
        ).data.cart

        expect(cart.item_total).toEqual(total)

        return cart
      }

      /** What the options list shows for a cart of this total. */
      const listedAt = async (total: number, optionId: string) => {
        const cart = await createCart(total)
        const { shipping_options } = (
          await api.get(
            `/store/shipping-options?cart_id=${cart.id}`,
            storeHeaders
          )
        ).data

        return shipping_options.find((option) => option.id === optionId)?.amount
      }

      /** What choosing the option charges a cart of this total. */
      const chargedAt = async (total: number, optionId: string) => {
        const cart = await createCart(total)
        const { shipping_methods } = (
          await api.post(
            `/store/carts/${cart.id}/shipping-methods?fields=*shipping_methods`,
            { option_id: optionId },
            storeHeaders
          )
        ).data.cart

        return shipping_methods[0].amount
      }

      const ALL_THREE = [
        "250 when item_total lte 4000",
        "150 when item_total gte 4001",
        "0 when item_total gte 4000",
      ]

      it("keeps the three prices of a new option, and lists it for each cart", async () => {
        const option = await createOption([
          UP_TO_4000,
          FROM_4001,
          FREE_FROM_4000,
        ])

        expect(said(await pricesOf(option.id))).toEqual(ALL_THREE)
        expect(await listedAt(3500, option.id)).toEqual(250)
        expect(await listedAt(4000, option.id)).toEqual(0)
        expect(await listedAt(4500, option.id)).toEqual(0)
      })

      it("keeps the option's own prices when free shipping is written on it, and lists it for each cart", async () => {
        const option = await createOption([UP_TO_4000, FROM_4001])
        const before = await pricesOf(option.id)

        await savePrices(option.id, [...before.map(kept), FREE_FROM_4000])

        const after = await pricesOf(option.id)
        expect(said(after)).toEqual(ALL_THREE)
        expect(after.slice(0, 2).map(({ id }) => id)).toEqual(
          before.map(({ id }) => id)
        )
        expect(await listedAt(3500, option.id)).toEqual(250)
        expect(await listedAt(4000, option.id)).toEqual(0)
        expect(await listedAt(4500, option.id)).toEqual(0)
      })

      it("charges the cart what the list showed", async () => {
        const option = await createOption([UP_TO_4000, FROM_4001])
        const before = await pricesOf(option.id)
        await savePrices(option.id, [...before.map(kept), FREE_FROM_4000])

        expect(await chargedAt(3500, option.id)).toEqual(250)
        expect(await chargedAt(4000, option.id)).toEqual(0)
        expect(await chargedAt(4500, option.id)).toEqual(0)
      })

      it("is back as it was once free shipping is taken off", async () => {
        const option = await createOption([UP_TO_4000, FROM_4001])
        const before = await pricesOf(option.id)
        await savePrices(option.id, [...before.map(kept), FREE_FROM_4000])

        // The undo's payload, and that of stopping it: the option's own prices, with their ids.
        await savePrices(option.id, before.map(kept))

        const after = await pricesOf(option.id)
        expect(after.map(({ id }) => id)).toEqual(before.map(({ id }) => id))
        expect(said(after)).toEqual(ALL_THREE.slice(0, 2))
        expect(await listedAt(3500, option.id)).toEqual(250)
        expect(await listedAt(4000, option.id)).toEqual(250)
        expect(await listedAt(4500, option.id)).toEqual(150)
      })

      /**
       * Uruguay pays 250 up to 4.000 and nothing from 4.001; everybody else
       * 300. Each save below sends the stored prices by their ids.
       */
      describe("saved again by their ids", () => {
        const setOption = async () => {
          const option = await createOption([
            { currency_code: "uyu", amount: 300 },
            {
              region_id: region.id,
              amount: 250,
              rules: [itemTotal("lte", 4000)],
            },
            {
              region_id: region.id,
              amount: 0,
              rules: [itemTotal("gte", 4001)],
            },
          ])
          const [flat, upTo4000, free] = await pricesOf(option.id)

          return { id: option.id, flat, upTo4000, free }
        }

        /** The option's prices, each with all its conditions. */
        const conditionsOf = async (optionId: string) =>
          (await pricesOf(optionId)).map(({ id, amount, price_rules }) => [
            id,
            amount,
            ...price_rules
              .map(
                ({ attribute, operator, value }) =>
                  `${attribute} ${operator} ${value}`
              )
              .sort(),
          ])

        it("keeps every condition when two saves in a row send only ids and amounts", async () => {
          const { id, flat, upTo4000, free } = await setOption()

          for (const amount of [260, 270]) {
            await savePrices(id, [
              { id: flat.id, amount: amount + 50 },
              { id: upTo4000.id, amount },
              { id: free.id, amount: 0 },
            ])
          }

          expect(await conditionsOf(id)).toEqual([
            [flat.id, 320],
            [
              upTo4000.id,
              270,
              "item_total lte 4000",
              `region_id eq ${region.id}`,
            ],
            [free.id, 0, "item_total gte 4001", `region_id eq ${region.id}`],
          ])
          expect(await listedAt(3500, id)).toEqual(270)
          expect(await chargedAt(3500, id)).toEqual(270)
          expect(await listedAt(4500, id)).toEqual(0)
          expect(await chargedAt(4500, id)).toEqual(0)
        })

        it("keeps a region's conditions when its prices are sent with the region or the currency alone", async () => {
          const { id, flat, upTo4000, free } = await setOption()

          await savePrices(id, [
            { id: flat.id, currency_code: "uyu", amount: 310 },
            { id: upTo4000.id, region_id: region.id, amount: 260 },
            { id: free.id, region_id: region.id, amount: 0 },
          ])
          await savePrices(id, [
            { id: flat.id, currency_code: "uyu", amount: 320 },
            { id: upTo4000.id, currency_code: "uyu", amount: 270 },
            { id: free.id, currency_code: "uyu", amount: 0 },
          ])

          expect((await conditionsOf(id)).map((one) => one.slice(1))).toEqual([
            [320],
            [270, "item_total lte 4000", `region_id eq ${region.id}`],
            [0, "item_total gte 4001", `region_id eq ${region.id}`],
          ])
          expect(await listedAt(3500, id)).toEqual(270)
          expect(await listedAt(4500, id)).toEqual(0)
        })

        it("takes a condition off when the price is sent with none", async () => {
          const { id, flat, upTo4000 } = await setOption()

          await savePrices(id, [
            { id: flat.id, currency_code: "uyu", amount: 300, rules: [] },
            {
              id: upTo4000.id,
              region_id: region.id,
              amount: 250,
              rules: [],
            },
          ])

          expect(await conditionsOf(id)).toEqual([
            [flat.id, 300],
            [upTo4000.id, 250, `region_id eq ${region.id}`],
          ])
          expect(await listedAt(4500, id)).toEqual(250)
        })

        // The admin's prices screen: a region's plain price goes without its
        // id, and one with conditions with it and all of them
        it("keeps them when the admin's screen saves twice", async () => {
          const { id, flat, upTo4000, free } = await setOption()
          const inUruguay = (price, amount) => ({
            id: price.id,
            region_id: region.id,
            amount,
            rules: price.price_rules
              .filter(({ attribute }) => attribute === "item_total")
              .map(({ operator, value }) => itemTotal(operator, Number(value))),
          })

          for (const amount of [260, 270]) {
            await savePrices(id, [
              { id: flat.id, currency_code: "uyu", amount: 300 },
              inUruguay(upTo4000, amount),
              inUruguay(free, 0),
              { region_id: region.id, amount: 290 },
            ])
          }

          expect((await conditionsOf(id)).map((one) => one.slice(1))).toEqual([
            [300],
            [290, `region_id eq ${region.id}`],
            [270, "item_total lte 4000", `region_id eq ${region.id}`],
            [0, "item_total gte 4001", `region_id eq ${region.id}`],
          ])
          expect(await listedAt(3500, id)).toEqual(270)
          expect(await listedAt(4500, id)).toEqual(0)
        })
      })
    })
  },
})
