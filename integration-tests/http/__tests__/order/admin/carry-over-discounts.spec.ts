import { updateCartPromotionsWorkflow } from "@medusajs/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { sendOrderItems } from "../../fixtures/order"

jest.setTimeout(600000)

/**
 * Pagly: what a change on a placed order does with its discounts when the
 * merchant asks to carry them over. One that stopped since (switched off,
 * deleted, or its campaign is over) stays on what was bought and gives nothing to
 * what is added. One that is still on is worked out again on the whole order,
 * unless another one stopped: then nothing bought moves until it is changed.
 *
 * The shirt is 1000, the mug 500 and the delivery 150, tax included.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let regionId: string
    let salesChannelId: string
    let shirt: string
    let mug: string
    let optionId: string
    let locationId: string
    let storeHeaders

    const post = async (path: string, body: object = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data
    const store = async (path: string, body: object = {}) =>
      (await api.post(`/store/${path}`, body, storeHeaders)).data
    const del = async (path: string) =>
      (await api.delete(`/admin/${path}`, adminHeaders)).data

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      storeHeaders = generateStoreHeaders({
        publishableKey: await generatePublishableKey(container),
      })

      await post("tax-regions", {
        country_code: "us",
        provider_id: "tp_system",
        default_tax_rate: { name: "IVA", rate: 22, code: "iva" },
      })
      regionId = (
        await post("regions", {
          name: "US",
          currency_code: "usd",
          countries: ["us"],
          payment_providers: ["pp_system_default"],
        })
      ).region.id
      for (const [attribute, value] of [
        ["region_id", regionId],
        ["currency_code", "usd"],
      ]) {
        await post("price-preferences", {
          attribute,
          value,
          is_tax_inclusive: true,
        }).catch(async () => {
          const { price_preferences } = (
            await api.get(
              `/admin/price-preferences?attribute=${attribute}&value=${value}`,
              adminHeaders
            )
          ).data
          await post(`price-preferences/${price_preferences[0].id}`, {
            is_tax_inclusive: true,
          })
        })
      }

      salesChannelId = (await post("sales-channels", { name: "Web" }))
        .sales_channel.id
      const { api_keys } = (await api.get("/admin/api-keys", adminHeaders)).data
      for (const { id, type } of api_keys) {
        if (type === "publishable") {
          await post(`api-keys/${id}/sales-channels`, { add: [salesChannelId] })
        }
      }

      locationId = (await post("stock-locations", { name: "Depot" }))
        .stock_location.id
      await post(`stock-locations/${locationId}/sales-channels`, {
        add: [salesChannelId],
      })
      await post(`stock-locations/${locationId}/fulfillment-providers`, {
        add: ["manual_test-provider"],
      })
      const profileId = (
        await post("shipping-profiles", { name: "Default", type: "default" })
      ).shipping_profile.id
      const [{ id: setId }] = (
        await post(
          `stock-locations/${locationId}/fulfillment-sets?fields=*fulfillment_sets`,
          { name: "Delivery", type: "shipping" }
        )
      ).stock_location.fulfillment_sets
      const [{ id: zoneId }] = (
        await post(`fulfillment-sets/${setId}/service-zones`, {
          name: "US",
          geo_zones: [{ type: "country", country_code: "us" }],
        })
      ).fulfillment_set.service_zones
      optionId = (
        await post("shipping-options", {
          name: "delivery",
          service_zone_id: zoneId,
          shipping_profile_id: profileId,
          provider_id: "manual_test-provider",
          price_type: "flat",
          type: {
            label: "Delivery",
            description: "Delivery",
            code: "delivery",
          },
          prices: [{ currency_code: "usd", amount: 150 }],
          rules: [],
        })
      ).shipping_option.id

      const createProduct = async (title: string, amount: number) =>
        (
          await post("products", {
            title,
            status: "published",
            shipping_profile_id: profileId,
            sales_channels: [{ id: salesChannelId }],
            options: [{ title: "Size", values: ["One"] }],
            variants: [
              {
                title,
                options: { Size: "One" },
                manage_inventory: false,
                prices: [{ currency_code: "usd", amount }],
              },
            ],
          })
        ).product.variants[0].id
      shirt = await createProduct("Shirt", 1000)
      mug = await createProduct("Mug", 500)

      await dbUtils.snapshot()
    })

    /** Each takes this much off a shirt, and off a mug, while it is on. */
    const KINDS = {
      "an amount per unit": {
        method: {
          type: "fixed",
          target_type: "items",
          allocation: "each",
          value: 300,
          max_quantity: 10,
          currency_code: "usd",
        },
        shirt: 300,
        mug: 300,
        delivery: 0,
      },
      "a percentage": {
        method: {
          type: "percentage",
          target_type: "order",
          allocation: "across",
          value: 10,
        },
        shirt: 100,
        mug: 50,
        delivery: 0,
      },
      "free shipping": {
        method: {
          type: "percentage",
          target_type: "shipping_methods",
          allocation: "across",
          value: 100,
        },
        shirt: 0,
        mug: 0,
        delivery: 150,
      },
      // 300 off the order, so 150 off each of the two shirts it is bought with.
      "an amount for the order": {
        method: {
          type: "fixed",
          target_type: "order",
          allocation: "across",
          value: 300,
          currency_code: "usd",
        },
        shirt: 150,
        mug: 0,
        delivery: 0,
      },
    }
    /** 300 off up to two units of the order, whichever they are. */
    const SOME_UNITS = {
      type: "fixed",
      target_type: "items",
      allocation: "once",
      value: 300,
      max_quantity: 2,
      currency_code: "usd",
    }
    type Kind = keyof typeof KINDS
    const KIND_NAMES = Object.keys(KINDS) as Kind[]

    const createPromotion = async (
      code: string,
      application_method: object,
      rest: object = {}
    ) =>
      (
        await post("promotions", {
          code,
          type: "standard",
          status: "active",
          is_tax_inclusive: true,
          campaign: {
            name: code,
            campaign_identifier: code,
            starts_at: "2020-01-01T00:00:00Z",
            ends_at: "2099-01-01T00:00:00Z",
          },
          ...rest,
          application_method,
        })
      ).promotion

    const COMBINES = {
      metadata: { combines_with: ["code", "automatic", "shipping"] },
    }

    /** The ways a discount stops, after the order was placed. */
    const STOPS = {
      "switched off": async ({ id }) => {
        await post(`promotions/${id}`, { status: "inactive" })
      },
      expired: async ({ campaign_id }) => {
        await post(`campaigns/${campaign_id}`, {
          ends_at: "2020-02-01T00:00:00Z",
        })
      },
      deleted: async ({ id }) => {
        await del(`promotions/${id}`)
      },
    }
    type Stop = keyof typeof STOPS
    const STOP_NAMES = Object.keys(STOPS) as Stop[]
    const STOPPED = KIND_NAMES.flatMap((kind) =>
      STOP_NAMES.map((stop) => [kind, stop] as const)
    )

    /** An order bought in the store with these codes, and paid. */
    const buy = async (
      codes: string[],
      items: { variant_id: string; quantity: number }[] = [
        { variant_id: shirt, quantity: 2 },
      ]
    ) => {
      const address = {
        address_1: "1 Main",
        city: "NY",
        country_code: "us",
        postal_code: "94016",
      }
      const { cart } = await store("carts", {
        region_id: regionId,
        sales_channel_id: salesChannelId,
        email: "buyer@test.com",
        shipping_address: address,
        billing_address: address,
        items,
      })
      await store(`carts/${cart.id}/shipping-methods`, { option_id: optionId })
      await store(`carts/${cart.id}/promotions`, { promo_codes: codes })
      const { payment_collection } = await store("payment-collections", {
        cart_id: cart.id,
      })
      await store(
        `payment-collections/${payment_collection.id}/payment-sessions`,
        { provider_id: "pp_system_default" }
      )
      const { order } = await store(`carts/${cart.id}/complete`)
      const paid = (
        await api.get(
          `/admin/orders/${order.id}?fields=*payment_collections.payments`,
          adminHeaders
        )
      ).data.order
      await post(
        `payments/${paid.payment_collections[0].payments[0].id}/capture`
      )

      return order.id as string
    }

    const cents = (amount: unknown) => Math.round(Number(amount) * 100) / 100
    const discounts = (line) =>
      (line.adjustments ?? [])
        .map((a) => `${a.code} ${cents(a.amount)}`)
        .sort()
        .join(", ")

    const read = (order) => ({
      total: cents(order.total),
      owed: cents(order.summary.pending_difference),
      items: order.items
        .filter((i) => Number(i.quantity) > 0)
        .map((i) => `${i.quantity} ${i.title}: ${discounts(i)}`)
        .sort(),
      deliveries: order.shipping_methods
        .map((m) => `${m.name}: ${discounts(m)}`)
        .sort(),
    })

    const getOrder = async (id: string) =>
      (
        await api.get(
          `/admin/orders/${id}?fields=id,version,total,summary,*items,*items.adjustments,*shipping_methods,*shipping_methods.adjustments`,
          adminHeaders
        )
      ).data.order
    const now = async (id: string) => read(await getOrder(id))
    const getPreview = async (id: string) =>
      (await api.get(`/admin/orders/${id}/preview`, adminHeaders)).data.order
    const preview = async (id: string) => read(await getPreview(id))

    const carryOver = async (id: string, carry_over_promotions = true) => {
      const { order_change } = await getPreview(id)
      await post(`order-changes/${order_change.id}`, { carry_over_promotions })
    }

    const startEdit = async (id: string) => {
      await post("order-edits", { order_id: id })
      await carryOver(id)
    }
    const lineOf = async (id: string, variantId = shirt) =>
      (await getOrder(id)).items.find((i) => i.variant_id === variantId)
    const setQuantity = async (
      id: string,
      quantity: number,
      variantId = shirt
    ) => {
      const { id: lineId } = await lineOf(id, variantId)
      await post(`order-edits/${id}/items/item/${lineId}`, { quantity })
    }
    /** The new price of the two shirts. */
    const setPrice = async (id: string, unit_price: number) => {
      const { id: lineId } = await lineOf(id)
      await post(`order-edits/${id}/items/item/${lineId}`, {
        quantity: 2,
        unit_price,
      })
    }
    const add = (id: string, variant_id: string, quantity = 1) =>
      post(`order-edits/${id}/items`, { items: [{ variant_id, quantity }] })
    const confirmEdit = async (id: string) => {
      await post(`order-edits/${id}/request`)
      await post(`order-edits/${id}/confirm`)
    }

    const send = async (id: string) => {
      const { items } = await getOrder(id)
      await sendOrderItems({
        api,
        orderId: id,
        items: items.map((i) => ({ id: i.id, quantity: i.quantity })),
        shippingOptionId: optionId,
        locationId,
      })
    }

    const receive = async (returnId: string, items: object[]) => {
      await post(`returns/${returnId}/receive`)
      await post(`returns/${returnId}/receive-items`, { items })
      await post(`returns/${returnId}/receive/confirm`)
    }

    /** Sends one shirt back on a return of its own, received. */
    const returnOneShirt = async (id: string) => {
      const { id: lineId } = await lineOf(id)
      const items = [{ id: lineId, quantity: 1 }]
      const { return: created } = await post("returns", {
        order_id: id,
        location_id: locationId,
      })
      await post(`returns/${created.id}/request-items`, { items })
      await post(`returns/${created.id}/request`)
      await receive(created.id, items)
    }

    const shirtAndTwoMugs = () => [
      { variant_id: shirt, quantity: 1 },
      { variant_id: mug, quantity: 2 },
    ]
    /** Two of any, and the cheapest one more is free, once. */
    const buyTwoGetOne = () => {
      const rules = [
        {
          attribute: "items.variant_id",
          operator: "in",
          values: [shirt, mug],
        },
      ]
      return createPromotion(
        "SALE",
        {
          type: "percentage",
          target_type: "items",
          allocation: "each",
          value: 100,
          max_quantity: 1,
          apply_to_quantity: 1,
          buy_rules_min_quantity: 2,
          buy_rules: rules,
          target_rules: rules,
        },
        { type: "buyget" }
      )
    }

    /** An order of two shirts with the discount, which then stops. */
    const buyThenStop = async (kind: Kind, stop: Stop) => {
      const promotion = await createPromotion("SALE", KINDS[kind].method)
      const id = await buy(["SALE"])
      const bought = await now(id)
      const off = KINDS[kind]
      expect(bought).toEqual(
        expect.objectContaining({
          total: 2 * (1000 - off.shirt) + 150 - off.delivery,
          owed: 0,
        })
      )
      await STOPS[stop](promotion)
      return { id, bought, off, promotion }
    }

    /**
     * An order with a percentage that is worth more since, and an amount for
     * some units, which the switch refuses.
     */
    const buyWithOneRefused = async () => {
      const { id: percentageId } = await createPromotion(
        "OFF",
        KINDS["a percentage"].method,
        COMBINES
      )
      await createPromotion("SOME", SOME_UNITS, COMBINES)
      const id = await buy(["OFF", "SOME"])
      expect((await now(id)).items[0]).toMatch(/OFF \d+, SOME \d+/)
      await post(`promotions/${percentageId}`, {
        application_method: { value: 25 },
      })
      return id
    }
    /** Tries the switch twice: the change stays at the amounts it had. */
    const expectRefusedTwice = async (id: string) => {
      const before = await preview(id)
      for (let i = 0; i < 2; i++) {
        const { response } = await carryOver(id).catch((e) => e)
        expect(response.status).toEqual(400)
        expect(response.data.message).toContain("SOME")
        expect(await preview(id)).toEqual(before)
      }
      return before
    }

    describe("an order edit", () => {
      describe.each(STOPPED)("%s, %s since", (kind, stop) => {
        it("changes nothing until something is added or removed", async () => {
          const { id, bought } = await buyThenStop(kind, stop)
          await post("order-edits", { order_id: id })

          await carryOver(id)
          expect(await preview(id)).toEqual(bought)
          await carryOver(id, false)
          expect(await preview(id)).toEqual(bought)
          await carryOver(id)
          expect(await preview(id)).toEqual(bought)

          await del(`order-edits/${id}`)
          expect(await now(id)).toEqual(bought)
        })

        it("keeps it on what was bought, and what is added pays the normal price", async () => {
          const { id, bought, off } = await buyThenStop(kind, stop)
          await startEdit(id)

          await add(id, mug)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ total: bought.total + 500, owed: 500 })
          )
          await setQuantity(id, 3)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ total: bought.total + 1500, owed: 1500 })
          )

          await confirmEdit(id)
          expect(await now(id)).toEqual({
            total: bought.total + 1500,
            owed: 1500,
            items: [
              "1 Mug: ",
              `3 Shirt: ${off.shirt ? `SALE ${2 * off.shirt}` : ""}`,
            ],
            deliveries: bought.deliveries,
          })
        })

        it("takes a unit off with its own share, and puts it back with it", async () => {
          const { id, bought, off } = await buyThenStop(kind, stop)
          await startEdit(id)

          for (const quantity of [3, 1, 2]) {
            await setQuantity(id, quantity)
            const added = Math.max(0, quantity - 2) * 1000
            const removed = Math.max(0, 2 - quantity) * (1000 - off.shirt)
            expect(await preview(id)).toEqual(
              expect.objectContaining({
                total: bought.total + added - removed,
                owed: added - removed,
              })
            )
          }
          expect(await preview(id)).toEqual(bought)

          await setQuantity(id, 1)
          await confirmEdit(id)
          expect(await now(id)).toEqual(
            expect.objectContaining({
              total: bought.total - (1000 - off.shirt),
              owed: -(1000 - off.shirt),
            })
          )
        })
      })

      it("leaves the bought units their discount when an added product is taken back off the edit", async () => {
        const { id, bought } = await buyThenStop("a percentage", "deleted")
        await startEdit(id)
        const { order_preview } = await add(id, mug)
        const action = order_preview.items
          .find((i) => i.variant_id === mug)
          .actions.find((a) => a.action === "ITEM_ADD")

        await del(`order-edits/${id}/items/${action.id}`)

        expect(await preview(id)).toEqual(bought)
      })

      it("takes one back at the average once a line has units of both prices", async () => {
        const { id } = await buyThenStop("an amount per unit", "switched off")
        await startEdit(id)
        await setQuantity(id, 3)
        await confirmEdit(id)
        // Two at 700 and one at 1000 are 2400, so one is 800.
        expect(await now(id)).toEqual(
          expect.objectContaining({ total: 2400 + 150, owed: 1000 })
        )

        await startEdit(id)
        expect(await preview(id)).toEqual(
          expect.objectContaining({ total: 2400 + 150, owed: 1000 })
        )
        await setQuantity(id, 2)
        expect(await preview(id)).toEqual(
          expect.objectContaining({ total: 1600 + 150, owed: 200 })
        )
      })

      it("keeps the exact cents of a discount that doesn't divide evenly", async () => {
        const promotion = await createPromotion(
          "SALE",
          KINDS["an amount for the order"].method
        )
        const id = await buy(
          ["SALE"],
          [
            { variant_id: shirt, quantity: 3 },
            { variant_id: mug, quantity: 1 },
          ]
        )
        const { total } = await getOrder(id)
        await STOPS.deleted(promotion)

        await startEdit(id)
        expect((await getPreview(id)).total).toEqual(total)
        await setQuantity(id, 2)
        await setQuantity(id, 3)
        await confirmEdit(id)
        expect(cents((await getOrder(id)).total)).toEqual(cents(total))
      })

      it("keeps the amount it had on a line's new price, up to that price", async () => {
        const { id } = await buyThenStop("an amount per unit", "deleted")
        await startEdit(id)

        for (const [price, total] of [
          [1200, 2 * 900 + 150],
          [800, 2 * 500 + 150],
          [200, 150],
        ]) {
          await setPrice(id, price)
          expect(await preview(id)).toEqual(expect.objectContaining({ total }))
        }
      })

      describe("a discount that is still on", () => {
        it.each([
          "an amount per unit",
          "a percentage",
          "free shipping",
        ] as const)("goes on working on what is added: %s", async (kind) => {
          const off = KINDS[kind]
          await createPromotion("SALE", off.method)
          const id = await buy(["SALE"])
          const bought = await now(id)
          await startEdit(id)
          expect(await preview(id)).toEqual(bought)

          await add(id, mug)
          await setQuantity(id, 3)
          const added = 1000 - off.shirt + 500 - off.mug
          expect(await preview(id)).toEqual({
            total: bought.total + added,
            owed: added,
            items: [
              `1 Mug: ${off.mug ? `SALE ${off.mug}` : ""}`,
              `3 Shirt: ${off.shirt ? `SALE ${3 * off.shirt}` : ""}`,
            ],
            deliveries: bought.deliveries,
          })
        })

        it("is worked out again with its value of now", async () => {
          const { method } = KINDS["a percentage"]
          const { id: promotionId } = await createPromotion("SALE", method)
          const id = await buy(["SALE"])
          await post(`promotions/${promotionId}`, {
            application_method: { value: 20 },
          })

          await startEdit(id)
          expect(await preview(id)).toEqual(
            expect.objectContaining({
              owed: -200,
              items: ["2 Shirt: SALE 400"],
            })
          )
        })

        it("is worked out again on a line's new price", async () => {
          await createPromotion("SALE", KINDS["a percentage"].method)
          const id = await buy(["SALE"])
          await startEdit(id)

          for (const price of [1200, 800]) {
            await setPrice(id, price)
            expect(await preview(id)).toEqual(
              expect.objectContaining({ total: 2 * price * 0.9 + 150 })
            )
          }
        })

        it("goes on working though its uses ran out", async () => {
          await createPromotion("SALE", KINDS["a percentage"].method, {
            limit: 1,
          })
          const id = await buy(["SALE"])
          const bought = await now(id)

          await startEdit(id)
          expect(await preview(id)).toEqual(bought)
          await add(id, mug)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ owed: 450 })
          )
        })

        it("doesn't discount more units of a line than it allows", async () => {
          await createPromotion("SALE", {
            ...KINDS["an amount per unit"].method,
            max_quantity: 3,
          })
          const id = await buy(["SALE"])

          await startEdit(id)
          await setQuantity(id, 5)
          expect(await preview(id)).toEqual(
            expect.objectContaining({
              owed: 3 * 1000 - 300,
              items: ["5 Shirt: SALE 900"],
            })
          )
        })

        it("charges the free unit when the ones it came with are taken off", async () => {
          await buyTwoGetOne()
          const id = await buy(["SALE"], shirtAndTwoMugs())
          expect((await now(id)).items).toEqual([
            "1 Shirt: ",
            "2 Mug: SALE 500",
          ])

          await startEdit(id)
          await setQuantity(id, 1, mug)
          expect(await preview(id)).toEqual(
            expect.objectContaining({
              owed: 0,
              items: ["1 Mug: ", "1 Shirt: "],
            })
          )
        })

        it.each([
          ["the whole order", KINDS["an amount for the order"].method],
          ["some of its units", SOME_UNITS],
        ])(
          "is refused, as before, when it is an amount for %s",
          async (_, method) => {
            // Its campaign has money left for the order.
            const budget = { type: "spend", limit: 5000, currency_code: "usd" }
            const promotion = await createPromotion("SALE", method, {
              campaign: { name: "C", campaign_identifier: "C", budget },
            })
            const id = await buy(["SALE"])
            const bought = await now(id)
            // Worth another amount now, so anything worked out again shows.
            await post(`promotions/${promotion.id}`, {
              application_method: { value: 100 },
            })
            await post("order-edits", { order_id: id })
            const before = await getPreview(id)

            const { response } = await carryOver(id).catch((e) => e)

            expect(response.status).toEqual(400)
            expect(response.data.message).toContain("SALE")
            expect(await preview(id)).toEqual(bought)
            const { order_change } = await getPreview(id)
            expect(order_change).toEqual(before.order_change)
            expect(order_change.carry_over_promotions).toBeFalsy()
          }
        )
      })

      it("leaves every amount as it was when the switch is refused", async () => {
        const id = await buyWithOneRefused()
        const bought = await now(id)
        await post("order-edits", { order_id: id })
        await expectRefusedTwice(id)

        await add(id, mug)
        const before = await expectRefusedTwice(id)
        expect(before.total).toEqual(bought.total + 500)
        await confirmEdit(id)

        expect(await now(id)).toEqual(before)
      })

      it.each(STOP_NAMES)(
        "keeps both of two discounts, and only the one still on works on what is added (%s)",
        async (stop) => {
          const stopped = await createPromotion(
            "GONE",
            KINDS["an amount per unit"].method,
            COMBINES
          )
          await createPromotion("ON", KINDS["a percentage"].method, COMBINES)
          const id = await buy(["GONE", "ON"])
          const bought = await now(id)
          expect(bought.items[0]).toMatch(/GONE \d+, ON \d+/)
          await STOPS[stop](stopped)

          await startEdit(id)
          expect(await preview(id)).toEqual(bought)
          await add(id, mug)
          await setQuantity(id, 3)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ owed: 450 + 900 })
          )
        }
      )

      /** The same numbers from 0 to 1 for a seed, each time. */
      const randomOf = (seed: number) => () => {
        seed = (seed * 16807) % 2147483647
        return seed / 2147483647
      }

      it.each(Array.from({ length: 24 }, (_, i) => i + 1))(
        "with some discounts stopped comes to the same until it changes, and then only by that (order %i)",
        async (seed) => {
          const random = randomOf(seed * 7919)
          const upTo = (max: number) => 1 + Math.floor(random() * max)
          const kinds = KIND_NAMES.sort(() => random() - 0.5).slice(0, upTo(3))
          const applied: { kind: Kind; code: string; promotion }[] = []
          for (const kind of kinds) {
            const { method } = KINDS[kind]
            const value = method.type === "fixed" ? upTo(700) : upTo(60)
            const code = `CODE${applied.length}`
            applied.push({
              kind,
              code,
              promotion: await createPromotion(
                code,
                { ...method, value },
                { ...COMBINES, is_tax_inclusive: random() < 0.7 }
              ),
            })
          }
          const id = await buy(
            applied.map(({ code }) => code),
            [
              { variant_id: shirt, quantity: upTo(4) },
              { variant_id: mug, quantity: upTo(3) },
            ]
          )
          // Some are sent, and one shirt comes back.
          const isSent = random() < 0.3
          if (isSent) {
            await send(id)
            await returnOneShirt(id)
          }
          const bought = await getOrder(id)

          const onOrder = [...bought.items, ...bought.shipping_methods]
            .flatMap(({ adjustments }) => adjustments ?? [])
            .map(({ code }) => code)
          applied.sort(
            (a, b) =>
              Number(onOrder.includes(b.code)) -
              Number(onOrder.includes(a.code))
          )

          // The first one stops, and any other may. One still on may give
          // another amount by now, and the store may have an automatic one.
          for (const [index, { kind, promotion }] of applied.entries()) {
            if (
              !index ||
              kind === "an amount for the order" ||
              random() < 0.4
            ) {
              await STOPS[STOP_NAMES[upTo(3) - 1]](promotion)
            } else if (random() < 0.5) {
              await post(`promotions/${promotion.id}`, {
                application_method: { value: upTo(60) },
              })
            }
          }
          if (random() < 0.5) {
            await createPromotion(
              "AUTO",
              { ...KINDS["a percentage"].method, value: upTo(60) },
              { ...COMBINES, is_automatic: true }
            )
          }

          await startEdit(id)
          expect(await preview(id)).toEqual(read(bought))

          await add(id, mug, 2)
          const boughtIds = bought.items.map((i) => i.id)
          const changed = await getPreview(id)
          const added = changed.items.find((i) => !boughtIds.includes(i.id))
          expect(added.total).toBeLessThanOrEqual(1000)
          expect(cents(changed.total)).toEqual(
            cents(bought.total + added.total)
          )

          // One sent can't be taken off, so another is added to its line.
          const line = bought.items.find((i) => i.variant_id === shirt)
          await setQuantity(id, line.quantity + (isSent ? 1 : -1))
          const { items } = await getPreview(id)
          const { total } = items.find((i) => i.id === line.id)
          if (isSent) {
            expect(total - line.total).toBeLessThanOrEqual(1000.01)
          } else {
            expect(total).toBeCloseTo(
              (line.total * (line.quantity - 1)) / line.quantity,
              2
            )
          }
          await confirmEdit(id)
          expect((await getOrder(id)).total).toBeCloseTo(
            bought.total + added.total + total - line.total,
            2
          )
        }
      )

      it("gives an automatic promotion of now only to what is added", async () => {
        const { id, bought } = await buyThenStop("a percentage", "deleted")
        await createPromotion("AUTO", KINDS["a percentage"].method, {
          is_automatic: true,
        })

        await startEdit(id)
        expect(await preview(id)).toEqual(bought)
        await add(id, mug)
        await setQuantity(id, 3)
        expect(await preview(id)).toEqual(
          expect.objectContaining({
            owed: 450 + 900,
            items: ["1 Mug: AUTO 50", "3 Shirt: AUTO 100, SALE 200"],
          })
        )
      })

      it("keeps the order two percentages were worked out in", async () => {
        const { method } = KINDS["a percentage"]
        await createPromotion("ON", { ...method, value: 20 }, COMBINES)
        const stopped = await createPromotion("GONE", method, COMBINES)
        const id = await buy(
          ["ON", "GONE"],
          [{ variant_id: shirt, quantity: 1 }]
        )
        const bought = await now(id)
        expect(bought.total).toEqual(720 + 150)
        await STOPS["switched off"](stopped)

        await startEdit(id)
        expect(await preview(id)).toEqual(bought)
      })

      it("never takes two discounts below zero", async () => {
        const { method } = KINDS["an amount per unit"]
        const stopped = await createPromotion("GONE", method, COMBINES)
        await createPromotion("ON", method, COMBINES)
        const id = await buy(["GONE", "ON"])
        const bought = await now(id)
        expect(bought.total).toEqual(2 * 400 + 150)
        await STOPS.deleted(stopped)

        await startEdit(id)
        expect(await preview(id)).toEqual(bought)
        await setPrice(id, 400)
        expect(await preview(id)).toEqual(
          expect.objectContaining({
            total: 150,
            items: ["2 Shirt: GONE 600, ON 200"],
          })
        )
        await setPrice(id, 200)
        expect(await preview(id)).toEqual(
          expect.objectContaining({
            total: 150,
            items: ["2 Shirt: GONE 400"],
          })
        )
        await setPrice(id, 0)
        expect(await preview(id)).toEqual(
          expect.objectContaining({ total: 150, items: ["2 Shirt: "] })
        )
      })

      it("keeps a free delivery that stopped beside a discount still on", async () => {
        const stopped = await createPromotion(
          "GONE",
          KINDS["free shipping"].method,
          COMBINES
        )
        await createPromotion("ON", KINDS["a percentage"].method, COMBINES)
        const id = await buy(["GONE", "ON"])
        const bought = await now(id)
        expect(bought.total).toEqual(1800)
        await STOPS["switched off"](stopped)

        await startEdit(id)
        await add(id, mug)
        expect(await preview(id)).toEqual(
          expect.objectContaining({
            total: 1800 + 450,
            deliveries: bought.deliveries,
          })
        )
      })

      it.each([
        ["a percentage", "amount", KINDS["a percentage"].method, 250],
        ["a percentage", "uses", KINDS["a percentage"].method, 0],
        [
          "an amount for the order",
          "amount",
          KINDS["an amount for the order"].method,
          300,
        ],
        [
          "an amount for the order",
          "uses",
          KINDS["an amount for the order"].method,
          0,
        ],
        ["an amount for some units", "amount", SOME_UNITS, 600],
        ["an amount for some units", "uses", SOME_UNITS, 0],
      ])(
        "keeps a discount whose campaign has no budget left (%s, by %s)",
        async (_kind, by, method, limit) => {
          const budget =
            by === "uses"
              ? { type: "usage", limit: 1 }
              : { type: "spend", limit, currency_code: "usd" }
          await createPromotion(
            "SALE",
            { ...method, currency_code: "usd" },
            {
              campaign: { name: "C", campaign_identifier: "C", budget },
            }
          )
          const id = await buy(["SALE"])
          const bought = await now(id)
          expect(bought.total).toBeLessThan(2150)

          await startEdit(id)
          expect(await preview(id)).toEqual(bought)
          await add(id, mug)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ total: bought.total + 500, owed: 500 })
          )
        }
      )

      it.each(STOP_NAMES)(
        "keeps an amount for some units that stopped (%s)",
        async (stop) => {
          const promotion = await createPromotion("SALE", SOME_UNITS)
          const id = await buy(["SALE"])
          const bought = await now(id)
          expect(bought.total).toEqual(2150 - 600)
          await STOPS[stop](promotion)

          await startEdit(id)
          expect(await preview(id)).toEqual(bought)
          await add(id, mug)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ total: bought.total + 500, owed: 500 })
          )
        }
      )

      it("keeps the free unit when the ones it came with are taken off", async () => {
        const promotion = await buyTwoGetOne()
        const id = await buy(["SALE"], shirtAndTwoMugs())
        await STOPS["switched off"](promotion)

        await startEdit(id)
        await setQuantity(id, 0, shirt)
        expect(await preview(id)).toEqual(
          expect.objectContaining({ owed: -1000, items: ["2 Mug: SALE 500"] })
        )
      })

      it("leaves what a gift card paid as it was", async () => {
        const { id } = await buyThenStop("a percentage", "deleted")
        await getContainer()
          .resolve(Modules.ORDER)
          .createOrderCreditLines([
            {
              order_id: id,
              amount: 400,
              reference: "gift-card",
              reference_id: "gift_1",
            },
          ])
        const bought = await now(id)
        const summary = (await getOrder(id)).summary

        await startEdit(id)
        const kept = await getPreview(id)
        expect(read(kept)).toEqual(bought)
        expect(kept.summary.pending_difference).toEqual(
          summary.pending_difference
        )
        await add(id, mug)
        await confirmEdit(id)
        expect(await now(id)).toEqual(
          expect.objectContaining({
            total: bought.total + 500,
            owed: bought.owed + 500,
          })
        )
      })

      it("works on an order converted from a draft whose discount was deleted", async () => {
        const promotion = await createPromotion(
          "SALE",
          KINDS["a percentage"].method
        )
        const { draft_order } = await post("draft-orders", {
          email: "buyer@test.com",
          region_id: regionId,
          sales_channel_id: salesChannelId,
          items: [{ variant_id: shirt, quantity: 2 }],
          shipping_methods: [
            { shipping_option_id: optionId, name: "delivery", amount: 150 },
          ],
          promo_codes: ["SALE"],
        })
        await post(`draft-orders/${draft_order.id}/convert-to-order`)
        await STOPS.deleted(promotion)
        const bought = await now(draft_order.id)

        await startEdit(draft_order.id)
        expect(await preview(draft_order.id)).toEqual(bought)
        await add(draft_order.id, mug)
        expect(await preview(draft_order.id)).toEqual(
          expect.objectContaining({ total: bought.total + 500 })
        )
      })

      it("does as before with the switch off", async () => {
        const { id, bought } = await buyThenStop(
          "an amount per unit",
          "switched off"
        )
        await post("order-edits", { order_id: id })
        await add(id, mug)
        await setQuantity(id, 3)
        await confirmEdit(id)
        expect(await now(id)).toEqual(
          expect.objectContaining({
            total: bought.total + 1500,
            owed: 1500,
            items: ["1 Mug: ", "3 Shirt: SALE 600"],
          })
        )
      })
    })

    describe.each(["exchange", "claim"] as const)("%s", (flow) => {
      /** One shirt comes back and a mug goes out. */
      const swap = async (id: string, carry = true) => {
        const { id: lineId } = await lineOf(id)
        const items = [{ id: lineId, quantity: 1 }]
        const created = (
          await post(`${flow}s`, {
            order_id: id,
            ...(flow === "claim" && { type: "replace" }),
          })
        )[flow]
        const path = `${flow}s/${created.id}`
        if (carry) {
          await carryOver(id)
        }
        const untouched = await preview(id)
        if (flow === "claim") {
          await post(`${path}/claim-items`, {
            items: [{ ...items[0], reason: "production_failure" }],
          })
        }
        const inbound = (await post(`${path}/inbound/items`, { items }))
          .order_preview
        const returnId = inbound.order_change.return_id
        await post(`${path}/outbound/items`, {
          items: [{ variant_id: mug, quantity: 1 }],
        })
        return { untouched, items, path, returnId, lineId }
      }

      it.each(STOPPED)(
        "keeps the discount of what was bought: %s, %s since",
        async (kind, stop) => {
          const { id, bought, off } = await buyThenStop(kind, stop)
          await send(id)

          const { untouched, path, items, returnId } = await swap(id)
          expect(untouched).toEqual(bought)
          expect(await preview(id)).toEqual(
            expect.objectContaining({
              total: bought.total + 500,
              items: ["1 Mug: ", bought.items[0]],
              deliveries: bought.deliveries,
            })
          )

          await post(`${path}/request`)
          await receive(returnId, items)
          expect(await now(id)).toEqual(
            expect.objectContaining({
              total: bought.total + 500 - (1000 - off.shirt),
            })
          )
        }
      )

      it.each(["an amount per unit", "a percentage"] as const)(
        "gives what goes out a discount that is still on: %s",
        async (kind) => {
          const off = KINDS[kind]
          await createPromotion("SALE", off.method)
          const id = await buy(["SALE"])
          const bought = await now(id)
          await send(id)

          const { path, items, returnId } = await swap(id)
          expect(await preview(id)).toEqual(
            expect.objectContaining({ total: bought.total + 500 - off.mug })
          )
          await post(`${path}/request`)
          await receive(returnId, items)
          expect(await now(id)).toEqual(
            expect.objectContaining({
              total: bought.total + 500 - off.mug - (1000 - off.shirt),
            })
          )
        }
      )

      it("leaves every amount as it was when the switch is refused", async () => {
        const id = await buyWithOneRefused()
        const bought = await now(id)
        await send(id)

        const { path, items, returnId } = await swap(id, false)
        const before = await expectRefusedTwice(id)
        expect(before.total).toEqual(bought.total + 500)
        await post(`${path}/request`)
        await receive(returnId, items)

        expect(await now(id)).toEqual(
          expect.objectContaining({
            // The shirt that came back takes half of what the two came to.
            total: before.total - (bought.total - 150) / 2,
            items: before.items,
          })
        )
      })

      it("leaves the order as it was when it is cancelled", async () => {
        const { id, bought } = await buyThenStop("a percentage", "deleted")
        await send(id)
        const { path } = await swap(id)

        await del(`${path}/request`)

        expect(await now(id)).toEqual(bought)
      })
    })

    describe("an offer's or a pack's discount", () => {
      /** As the plugin does: the offer each variant is on, only in a cart. */
      let offers: Record<string, { tag: string; percentage?: number }> = {}

      beforeAll(() => {
        updateCartPromotionsWorkflow.hooks.setPromotionContext(
          async ({ cart }) =>
            new StepResponse(
              Object.keys(offers).length
                ? {
                    items: (cart as any).items.map((item) => ({
                      ...item,
                      pagly_offer: offers[item.variant_id]?.tag,
                      pagly_offer_percentage:
                        offers[item.variant_id]?.percentage,
                    })),
                  }
                : {}
            )
        )
      })
      afterEach(() => {
        offers = {}
      })

      const COMBINES_WITH_OFFERS = {
        metadata: { combines_with: ["code", "volume", "shipping"] },
      }

      const createOffer = (tag: string, value: number, rest: object = {}) =>
        createPromotion(
          tag,
          {
            type: "percentage",
            target_type: "items",
            allocation: "each",
            max_quantity: 10000,
            value,
            target_rules: [
              {
                attribute: "items.pagly_offer",
                operator: "eq",
                values: [tag],
              },
            ],
          },
          {
            type: "offer",
            is_automatic: true,
            is_tax_inclusive: false,
            ...rest,
          }
        )

      /** Two shirts at 20% off, bought with these codes. */
      const buyOffer = async (codes: string[] = []) => {
        await createOffer("TWO", 20, COMBINES)
        offers = { [shirt]: { tag: "TWO" } }
        const id = await buy(codes)
        return { id, bought: await now(id) }
      }

      it("stays on what an edit leaves as it was, and what is added pays the normal price", async () => {
        const { id, bought } = await buyOffer()
        expect(bought).toEqual(
          expect.objectContaining({ total: 1600 + 150, owed: 0 })
        )

        await startEdit(id)
        expect(await preview(id)).toEqual(bought)
        await add(id, mug)
        await confirmEdit(id)

        expect(await now(id)).toEqual({
          ...bought,
          total: bought.total + 500,
          owed: 500,
          items: ["1 Mug: ", ...bought.items],
        })
      })

      it("follows the units an edit leaves", async () => {
        const { id, bought } = await buyOffer()
        await startEdit(id)

        for (const [quantity, difference] of [
          [1, -800],
          [3, 1000],
          [2, 0],
        ]) {
          await setQuantity(id, quantity)
          expect(await preview(id)).toEqual(
            expect.objectContaining({
              total: bought.total + difference,
              owed: difference,
            })
          )
        }
      })

      it("keeps each product's own part of a pack at a fixed price", async () => {
        await createOffer("PACK", 10)
        offers = {
          [shirt]: { tag: "PACK", percentage: 30 },
          [mug]: { tag: "PACK", percentage: 50 },
        }
        const id = await buy([], shirtAndTwoMugs())
        const bought = await now(id)
        expect(bought.total).toEqual(700 + 500 + 150)

        await startEdit(id)
        expect(await preview(id)).toEqual(bought)
      })

      it("stays beside a code that is still on, which goes on working on what is added", async () => {
        await createPromotion(
          "ON",
          KINDS["a percentage"].method,
          COMBINES_WITH_OFFERS
        )
        const { id, bought } = await buyOffer(["ON"])
        expect(bought.items[0]).toMatch(/ON \d+, TWO \d+/)

        await startEdit(id)
        expect(await preview(id)).toEqual(bought)
        await add(id, mug)
        expect(await preview(id)).toEqual(
          expect.objectContaining({
            total: bought.total + 450,
            owed: 450,
            items: ["1 Mug: ON 50", ...bought.items],
          })
        )
      })

      it.each(["exchange", "claim"] as const)(
        "%s: stays when something is sent free instead, and comes off once for what comes back",
        async (flow) => {
          const { id, bought } = await buyOffer()
          await send(id)
          const { id: lineId } = await lineOf(id)
          const items = [{ id: lineId, quantity: 1 }]
          const created = (
            await post(`${flow}s`, {
              order_id: id,
              ...(flow === "claim" && { type: "replace" }),
            })
          )[flow]
          const path = `${flow}s/${created.id}`
          await carryOver(id)
          expect(await preview(id)).toEqual(bought)

          if (flow === "claim") {
            await post(`${path}/claim-items`, {
              items: [{ ...items[0], reason: "production_failure" }],
            })
          }
          const { order_preview } = await post(`${path}/inbound/items`, {
            items,
          })
          // What replaces it is free.
          await post(`${path}/outbound/items`, {
            items: [{ variant_id: shirt, quantity: 1, unit_price: 0 }],
          })
          expect(await preview(id)).toEqual(
            expect.objectContaining({ total: bought.total, owed: 0 })
          )

          await post(`${path}/request`)
          await receive(order_preview.order_change.return_id, items)
          expect(await now(id)).toEqual(
            expect.objectContaining({ total: bought.total - 800, owed: -800 })
          )
        }
      )
    })

    it("gives back what was paid for a unit returned after an edit", async () => {
      const { id, bought } = await buyThenStop("an amount per unit", "deleted")
      await startEdit(id)
      await add(id, mug)
      await confirmEdit(id)
      await send(id)

      await returnOneShirt(id)

      expect(await now(id)).toEqual(
        expect.objectContaining({
          total: bought.total + 500 - 700,
          owed: 500 - 700,
        })
      )
    })
  },
})
