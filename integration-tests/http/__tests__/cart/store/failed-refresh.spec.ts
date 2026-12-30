import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules, ProductStatus } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

/**
 * A change to the cart that fails leaves it as it was. The shipping here costs
 * less from $ 100 on, so the change also reprices it, taxes it again and works
 * out its discount again before it fails.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("a cart change that fails after shipping was repriced", () => {
      let container
      let storeHeaders
      let cartId: string
      let variantId: string

      const admin = async (path: string, body: Record<string, unknown>) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data

      const store = async (path: string, body: Record<string, unknown>) =>
        (await api.post(`/store/${path}`, body, storeHeaders)).data

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, container)
        storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })

        const { region } = await admin("regions", {
          name: "US",
          currency_code: "usd",
          countries: ["us"],
          automatic_taxes: true,
          payment_providers: ["pp_system_default"],
        })
        await admin("tax-regions", {
          country_code: "us",
          provider_id: "tp_system",
          default_tax_rate: { code: "us10", name: "US 10", rate: 10 },
        })
        const { sales_channel } = await admin("sales-channels", { name: "Web" })
        const { shipping_profile } = await admin("shipping-profiles", {
          name: "Parcels",
          type: "default",
        })
        const { product } = await admin("products", {
          title: "Mug",
          status: ProductStatus.PUBLISHED,
          options: [{ title: "Size", values: ["S"] }],
          variants: [
            {
              title: "S",
              prices: [{ currency_code: "usd", amount: 60 }],
              options: { Size: "S" },
              manage_inventory: false,
            },
          ],
          sales_channels: [{ id: sales_channel.id }],
          shipping_profile_id: shipping_profile.id,
        })
        variantId = product.variants[0].id

        const { stock_location } = await admin("stock-locations", {
          name: "Warehouse",
        })
        await admin(`stock-locations/${stock_location.id}/sales-channels`, {
          add: [sales_channel.id],
        })
        await admin(
          `stock-locations/${stock_location.id}/fulfillment-providers`,
          { add: ["manual_test-provider"] }
        )
        const { fulfillment_sets } = (
          await admin(
            `stock-locations/${stock_location.id}/fulfillment-sets?fields=*fulfillment_sets`,
            { name: "Delivery", type: "delivery" }
          )
        ).stock_location
        const { fulfillment_set } = await admin(
          `fulfillment-sets/${fulfillment_sets[0].id}/service-zones`,
          { name: "US", geo_zones: [{ type: "country", country_code: "us" }] }
        )
        const { shipping_option } = await admin("shipping-options", {
          name: "Parcel",
          service_zone_id: fulfillment_set.service_zones[0].id,
          shipping_profile_id: shipping_profile.id,
          provider_id: "manual_test-provider",
          price_type: "flat",
          type: { label: "Parcel", description: "Parcel", code: "parcel" },
          prices: [
            { currency_code: "usd", amount: 10 },
            {
              currency_code: "usd",
              amount: 6,
              rules: [{ attribute: "item_total", operator: "gte", value: 100 }],
            },
          ],
          rules: [],
        })
        await admin("promotions", {
          code: "HALFSHIP",
          type: "standard",
          status: "active",
          application_method: {
            type: "percentage",
            target_type: "shipping_methods",
            allocation: "each",
            value: 50,
            max_quantity: 1,
            currency_code: "usd",
          },
        })

        const { cart } = await store("carts", {
          currency_code: "usd",
          region_id: region.id,
          sales_channel_id: sales_channel.id,
          shipping_address: {
            address_1: "1 Main St",
            city: "Austin",
            country_code: "us",
            postal_code: "78701",
          },
          items: [{ variant_id: variantId, quantity: 1 }],
        })
        cartId = cart.id
        await store(`carts/${cartId}/shipping-methods`, {
          option_id: shipping_option.id,
        })
        await store(`carts/${cartId}/promotions`, { promo_codes: ["HALFSHIP"] })
        await store("payment-collections", { cart_id: cartId })
      })

      afterEach(() => {
        jest.restoreAllMocks()
      })

      const read = async () => {
        const cart = await container
          .resolve(Modules.CART)
          .retrieveCart(cartId, {
            select: ["total", "tax_total", "shipping_total", "discount_total"],
            relations: [
              "items",
              "items.tax_lines",
              "items.adjustments",
              "shipping_methods",
              "shipping_methods.tax_lines",
              "shipping_methods.adjustments",
            ],
          })
        const [method, ...otherMethods] = cart.shipping_methods
        expect(otherMethods).toEqual([])

        return {
          items: cart.items.map(({ quantity, unit_price, tax_lines }) => ({
            quantity: Number(quantity),
            unit_price: Number(unit_price),
            tax: tax_lines.map(({ rate }) => Number(rate)),
          })),
          shipping: {
            amount: Number(method.amount),
            tax: method.tax_lines.map(({ rate }) => Number(rate)),
            discounts: method.adjustments.map(({ code, amount }) => ({
              code,
              amount: Number(amount),
            })),
          },
          total: Number(cart.total),
          tax_total: Number(cart.tax_total),
          shipping_total: Number(cart.shipping_total),
          discount_total: Number(cart.discount_total),
        }
      }

      const addAnother = () =>
        api
          .post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: variantId, quantity: 1 },
            storeHeaders
          )
          .then(({ status }) => status)
          .catch(({ response }) => response.status)

      it("leaves the shipping with one tax and one discount, as they were", async () => {
        const before = await read()
        expect(before.shipping).toEqual({
          amount: 10,
          tax: [10],
          discounts: [{ code: "HALFSHIP", amount: 5 }],
        })

        jest
          .spyOn(container.resolve(Modules.PAYMENT), "updatePaymentCollections")
          .mockRejectedValueOnce(new Error("the payment can't be updated"))

        expect(await addAnother()).toBe(500)
        expect(await read()).toEqual(before)

        // The same change, when nothing fails.
        expect(await addAnother()).toBe(200)
        const after = await read()
        expect(after.items.map(({ quantity }) => quantity)).toEqual([2])
        expect(after.shipping).toEqual({
          amount: 6,
          tax: [10],
          discounts: [{ code: "HALFSHIP", amount: 3 }],
        })
      })
    })
  },
})
