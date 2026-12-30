import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import {
  createOrderSeeder,
  createSentOrder,
  sendOrderItems,
} from "../../fixtures/order"

jest.setTimeout(300000)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    let container

    beforeEach(async () => {
      container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
    })

    const post = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data

    const createShippingPromotion = async (
      code: string,
      value: number,
      is_automatic = true,
      shippingOptionTypeId?: string
    ) =>
      (
        await post("promotions", {
          code,
          type: "standard",
          status: "active",
          is_automatic,
          application_method: {
            type: "fixed",
            target_type: "shipping_methods",
            allocation: "each",
            value,
            max_quantity: 1,
            currency_code: "usd",
            ...(shippingOptionTypeId && {
              target_rules: [
                {
                  attribute:
                    "shipping_methods.shipping_option.shipping_option_type_id",
                  operator: "eq",
                  values: [shippingOptionTypeId],
                },
              ],
            }),
          },
        })
      ).promotion

    /** The delivery costs 1100. */
    const PROMOTIONS = { SHIP_100: 100, SHIP_200: 200 }

    const createPromotions = async (codes: string[], isAutomatic = true) => {
      for (const code of codes) {
        await createShippingPromotion(code, PROMOTIONS[code], isAutomatic)
      }
    }

    const getOrder = async (id: string) =>
      (await api.get(`/admin/orders/${id}`, adminHeaders)).data.order

    /**
     * The order's delivery has each discount once, now and in every version
     * it ever had, and the total counts each once.
     */
    const expectEachDiscountOnce = async (
      orderId: string,
      codes: string[],
      { version, items }: { version?: number; items: number }
    ) => {
      const order = await getOrder(orderId)
      const discount = codes.reduce((sum, code) => sum + PROMOTIONS[code], 0)
      const method = order.shipping_methods.find((m) => m.amount === 1100)

      expect(method.adjustments.map((a) => a.code).sort()).toEqual(codes)
      expect(order).toEqual(
        expect.objectContaining({
          shipping_total: 1100 - discount,
          discount_total: discount,
          total: items + 1100 - discount,
        })
      )
      if (version) {
        expect(order.version).toEqual(version)
      }

      const rows = await container
        .resolve(Modules.ORDER)
        .listOrderShippingMethodAdjustments(
          { shipping_method_id: method.id },
          { take: null }
        )
      const kept = rows.map((r) => `${r.version} ${r.code}`).sort()
      const versions = [...new Set(rows.map((r) => r.version))]

      expect(versions).toContain(order.version)
      expect(kept).toEqual(
        versions.flatMap((v) => codes.map((code) => `${v} ${code}`)).sort()
      )

      return order
    }

    // Pagly: a delivery takes one shipping discount, the biggest it was offered.
    describe("a cart offered two discounts on the same delivery", () => {
      const both = ["SHIP_100", "SHIP_200"]
      const biggest = ["SHIP_200"]

      it.each([
        ["automatic", true],
        ["typed", false],
      ])("becomes an order with the biggest (%s)", async (_, isAutomatic) => {
        const { region, salesChannel, product, shippingOption } =
          await createOrderSeeder({ api, container })
        const storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })
        const store = async (path: string, body = {}) =>
          (await api.post(`/store/${path}`, body, storeHeaders)).data

        await createPromotions(both, isAutomatic)

        const address = {
          address_1: "test address 1",
          city: "ny",
          country_code: "us",
          province: "ny",
          postal_code: "94016",
        }
        const { cart } = await store("carts", {
          email: "tony@stark-industries.com",
          region_id: region.id,
          sales_channel_id: salesChannel.id,
          shipping_address: address,
          billing_address: address,
          items: [{ quantity: 1, variant_id: product.variants[0].id }],
        })
        await store(`carts/${cart.id}/shipping-methods`, {
          option_id: shippingOption.id,
        })
        if (!isAutomatic) {
          await store(`carts/${cart.id}/promotions`, { promo_codes: both })
        }

        const ready = (
          await api.get(
            `/store/carts/${cart.id}?fields=total,*shipping_methods.adjustments`,
            storeHeaders
          )
        ).data.cart
        expect(
          ready.shipping_methods[0].adjustments.map((a) => a.code).sort()
        ).toEqual(biggest)
        expect(ready.total).toEqual(1000)

        const { payment_collection } = await store("payment-collections", {
          cart_id: cart.id,
        })
        await store(
          `payment-collections/${payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" }
        )

        const completed = await api
          .post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
          .catch((e) => e.response)

        expect(completed.data).toEqual(
          expect.objectContaining({ type: "order" })
        )
        await expectEachDiscountOnce(completed.data.order.id, biggest, {
          version: 1,
          items: 100,
        })
      })
    })

    describe.each([
      ["one discount", ["SHIP_100"], ["SHIP_100"]],
      ["two discounts", ["SHIP_100", "SHIP_200"], ["SHIP_200"]],
    ])("an order offered %s on its delivery", (_, offered, codes) => {
      const createDiscountedOrder = async () => {
        await createPromotions(offered)

        return await createSentOrder({ api, container })
      }

      it("keeps each once through order edits", async () => {
        const { order, large } = await createDiscountedOrder()

        for (const [index, carryOver] of [false, true, true].entries()) {
          const { order_change } = await post("order-edits", {
            order_id: order.id,
          })
          if (carryOver) {
            await post(`order-changes/${order_change.id}`, {
              carry_over_promotions: true,
            })
          }
          const { order_preview } = await post(`order-edits/${order.id}/items`, {
            items: [{ variant_id: large.variant_id, quantity: 1 }],
          })
          await post(`order-edits/${order.id}/confirm`)

          const { total } = await expectEachDiscountOnce(order.id, codes, {
            items: 800 + index * 100,
          })
          expect(order_preview.total).toEqual(total)
        }
      })

      it("discounts a delivery added in an edit that keeps the discounts", async () => {
        const { order, large } = await createDiscountedOrder()

        const { order_change } = await post("order-edits", {
          order_id: order.id,
        })
        await post(`order-changes/${order_change.id}`, {
          carry_over_promotions: true,
        })
        await post(`order-edits/${order.id}/shipping-method`, {
          shipping_option_id: order.shipping_methods[0].shipping_option_id,
          custom_amount: 500,
        })
        await post(`order-edits/${order.id}/items`, {
          items: [{ variant_id: large.variant_id, quantity: 1 }],
        })
        await post(`order-edits/${order.id}/confirm`)

        const { shipping_methods, shipping_total } = await getOrder(order.id)
        const discount = codes.reduce((sum, code) => sum + PROMOTIONS[code], 0)
        const added = shipping_methods.find((m) => m.amount === 500)
        expect(added.adjustments.map((a) => a.code)).toEqual(codes)
        expect(shipping_total).toEqual(1100 + 500 - 2 * discount)
      })

      it("keeps each once when a return is received", async () => {
        const { order, large, location } = await createDiscountedOrder()

        const id = (
          await post("returns", {
            order_id: order.id,
            location_id: location.id,
          })
        ).return.id
        const items = [{ id: large.id, quantity: 1 }]
        await post(`returns/${id}/request-items`, { items })
        await post(`returns/${id}/request`)
        await expectEachDiscountOnce(order.id, codes, { items: 700 })

        await post(`returns/${id}/receive`)
        await post(`returns/${id}/receive-items`, { items })
        await post(`returns/${id}/receive/confirm`)
        await expectEachDiscountOnce(order.id, codes, { items: 600 })
      })

      it("keeps each once when a return is canceled", async () => {
        const { order, large, location } = await createDiscountedOrder()

        const id = (
          await post("returns", {
            order_id: order.id,
            location_id: location.id,
          })
        ).return.id
        await post(`returns/${id}/request-items`, {
          items: [{ id: large.id, quantity: 1 }],
        })
        await post(`returns/${id}/request`)
        await post(`returns/${id}/cancel`)

        await expectEachDiscountOnce(order.id, codes, { items: 700 })
      })

      it("keeps each once when an exchange is made, and canceled", async () => {
        const { order, large, small, location } = await createDiscountedOrder()

        const id = (await post("exchanges", { order_id: order.id })).exchange.id
        await post(`exchanges/${id}/inbound/items`, {
          location_id: location.id,
          items: [{ id: large.id, quantity: 1 }],
        })
        await post(`exchanges/${id}/outbound/items`, {
          items: [{ variant_id: small.variant_id, quantity: 1 }],
        })
        await post(`exchanges/${id}/request`)
        await expectEachDiscountOnce(order.id, codes, { items: 800 })

        await post(`exchanges/${id}/cancel`)
        await expectEachDiscountOnce(order.id, codes, { items: 700 })
      })

      it("keeps each once when a claim is made, and canceled", async () => {
        const { order, large, small } = await createDiscountedOrder()

        const id = (
          await post("claims", { order_id: order.id, type: "replace" })
        ).claim.id
        await post(`claims/${id}/inbound/items`, {
          items: [{ id: large.id, quantity: 1 }],
        })
        await post(`claims/${id}/outbound/items`, {
          items: [{ variant_id: small.variant_id, quantity: 1 }],
        })
        await post(`claims/${id}/request`)
        await expectEachDiscountOnce(order.id, codes, { items: 800 })

        await post(`claims/${id}/cancel`)
        await expectEachDiscountOnce(order.id, codes, { items: 700 })
      })

      it("keeps each once in a draft order, edited and converted", async () => {
        const { region, salesChannel, shippingOption } =
          await createOrderSeeder({ api, container })
        await createPromotions(offered, false)

        const { draft_order } = await post("draft-orders", {
          email: "tony@stark-industries.com",
          region_id: region.id,
          sales_channel_id: salesChannel.id,
          items: [{ title: "Custom", unit_price: 50, quantity: 1 }],
          shipping_methods: [
            {
              shipping_option_id: shippingOption.id,
              name: "Delivery",
              amount: 1100,
            },
          ],
          promo_codes: offered,
        })
        await expectEachDiscountOnce(draft_order.id, codes, {
          version: 1,
          items: 50,
        })

        await post(`draft-orders/${draft_order.id}/edit`)
        await post(`draft-orders/${draft_order.id}/edit/items`, {
          items: [{ title: "Another", unit_price: 50, quantity: 1 }],
        })
        await post(`draft-orders/${draft_order.id}/edit/confirm`)
        await expectEachDiscountOnce(draft_order.id, codes, {
          version: 2,
          items: 100,
        })

        await post(`draft-orders/${draft_order.id}/convert-to-order`)
        await expectEachDiscountOnce(draft_order.id, codes, { items: 100 })
      })
    })

    describe("an order with two deliveries and different discounts", () => {
      const discounts = {
        Standard: { STANDARD_100: 100 },
        Express: { EXPRESS_200: 200 },
      }

      const expectOwnDiscounts = async (orderId: string, items: number) => {
        const order = await getOrder(orderId)

        const now = {}
        for (const { id, name, adjustments } of order.shipping_methods) {
          const byCode = (rows) =>
            Object.fromEntries(rows.map((r) => [r.code, Number(r.amount)]))
          now[name] = byCode(adjustments)
          expect(adjustments).toHaveLength(1)

          const rows = await container
            .resolve(Modules.ORDER)
            .listOrderShippingMethodAdjustments(
              { shipping_method_id: id },
              { take: null }
            )
          const versions = [...new Set(rows.map((r) => r.version))]
          expect(versions).toContain(order.version)
          for (const version of versions) {
            const kept = rows.filter((r) => r.version === version)
            expect(kept).toHaveLength(1)
            expect(byCode(kept)).toEqual(discounts[name])
          }
        }

        expect(now).toEqual(discounts)
        // 1100 + 700, less 100 and 200. BOTH_50 is the smaller on each.
        expect(order).toEqual(
          expect.objectContaining({
            shipping_total: 1500,
            discount_total: 300,
            total: items + 1500,
          })
        )
      }

      it("keeps each once, on its own delivery, through an edit and returns", async () => {
        const seeder = await createOrderSeeder({ api, container })
        const { region, salesChannel, product, shippingOption } = seeder
        const storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })
        const store = async (path: string, body = {}) =>
          (await api.post(`/store/${path}`, body, storeHeaders)).data

        // A cart takes one delivery for each shipping profile of its products.
        await post(`shipping-options/${shippingOption.id}`, {
          name: "Standard",
        })
        const { shipping_profile } = await post("shipping-profiles", {
          name: "Fragile",
          type: "fragile",
        })
        const fragile = (
          await post("products", {
            title: "Vase",
            status: "published",
            shipping_profile_id: shipping_profile.id,
            options: [{ title: "size", values: ["one"] }],
            variants: [
              {
                title: "One",
                manage_inventory: false,
                options: { size: "one" },
                prices: [{ currency_code: "usd", amount: 100 }],
              },
            ],
          })
        ).product
        const express = (
          await post("shipping-options", {
            name: "Express",
            service_zone_id: seeder.fulfillmentSet.service_zones[0].id,
            shipping_profile_id: shipping_profile.id,
            provider_id: "manual_test-provider",
            price_type: "flat",
            type: { label: "Express", description: "Fast", code: "express" },
            prices: [{ currency_code: "usd", amount: 700 }],
            rules: [],
          })
        ).shipping_option

        await createShippingPromotion("BOTH_50", 50)
        await createShippingPromotion(
          "STANDARD_100",
          100,
          true,
          shippingOption.type.id
        )
        await createShippingPromotion("EXPRESS_200", 200, true, express.type.id)

        const address = {
          address_1: "test address 1",
          city: "ny",
          country_code: "us",
          province: "ny",
          postal_code: "94016",
        }
        const { cart } = await store("carts", {
          email: "tony@stark-industries.com",
          region_id: region.id,
          sales_channel_id: salesChannel.id,
          shipping_address: address,
          billing_address: address,
          items: [
            { quantity: 3, variant_id: product.variants[0].id },
            { quantity: 1, variant_id: fragile.variants[0].id },
          ],
        })
        for (const option of [shippingOption, express]) {
          await store(`carts/${cart.id}/shipping-methods`, {
            option_id: option.id,
          })
        }
        const { payment_collection } = await store("payment-collections", {
          cart_id: cart.id,
        })
        await store(
          `payment-collections/${payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" }
        )
        const completed = await api
          .post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
          .catch((e) => e.response)
        expect(completed.data).toEqual(
          expect.objectContaining({ type: "order" })
        )
        const { order } = completed.data
        await expectOwnDiscounts(order.id, 400)

        const line = order.items.find(
          (i) => i.variant_id === product.variants[0].id
        )
        await sendOrderItems({
          api,
          orderId: order.id,
          items: [{ id: line.id, quantity: 3 }],
        })

        await post("order-edits", { order_id: order.id })
        await post(`order-edits/${order.id}/items`, {
          items: [{ variant_id: fragile.variants[0].id, quantity: 1 }],
        })
        await post(`order-edits/${order.id}/confirm`)
        await expectOwnDiscounts(order.id, 500)

        const items = [{ id: line.id, quantity: 1 }]
        const requestReturn = async () => {
          const { id } = (
            await post("returns", {
              order_id: order.id,
              location_id: seeder.stockLocation.id,
            })
          ).return
          await post(`returns/${id}/request-items`, { items })
          await post(`returns/${id}/request`)

          return id
        }

        const received = await requestReturn()
        await post(`returns/${received}/receive`)
        await post(`returns/${received}/receive-items`, { items })
        await post(`returns/${received}/receive/confirm`)
        await expectOwnDiscounts(order.id, 400)

        await post(`returns/${await requestReturn()}/cancel`)
        await expectOwnDiscounts(order.id, 400)
      })
    })
  },
})
