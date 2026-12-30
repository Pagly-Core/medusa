import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  Modules,
  PromotionStatus,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(300000)

const PRICE = 1500
const OFF = 100
const BUYER = "buyer@test.com"
const OTHER = "other@test.com"

/**
 * Pagly: a draft's codes count when it becomes an order, as a cart's do. Until
 * then it holds nothing. One used up meanwhile refuses the conversion: the draft
 * never becomes an order at another price, nor at a discount it has no right to.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let storeHeaders
    let regionId: string
    let salesChannelId: string
    let variantId: string
    let inventoryItemId: string
    let locationId: string

    const post = async (path: string, body: object = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data
    const store = async (path: string, body: object = {}) =>
      (await api.post(`/store/${path}`, body, storeHeaders)).data
    const answer = (request: Promise<any>) =>
      request.then(
        ({ status, data }) => ({ status, data }),
        ({ response }) => ({ status: response.status, data: response.data })
      )

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      storeHeaders = generateStoreHeaders({
        publishableKey: await generatePublishableKey(container),
      })
      regionId = (
        await post("regions", {
          name: "US",
          currency_code: "usd",
          countries: ["us"],
          payment_providers: ["pp_system_default"],
          automatic_taxes: false,
        })
      ).region.id
      salesChannelId = (await post("sales-channels", { name: "Web" }))
        .sales_channel.id
      locationId = (await post("stock-locations", { name: "Depot" }))
        .stock_location.id
      await post(`stock-locations/${locationId}/sales-channels`, {
        add: [salesChannelId],
      })
      inventoryItemId = (
        await post("inventory-items", { sku: "tee", requires_shipping: false })
      ).inventory_item.id
      await post(`inventory-items/${inventoryItemId}/location-levels`, {
        location_id: locationId,
        stocked_quantity: 100,
      })
      variantId = (
        await post("products", {
          title: "Tee",
          status: ProductStatus.PUBLISHED,
          options: [{ title: "Size", values: ["S"] }],
          sales_channels: [{ id: salesChannelId }],
          variants: [
            {
              title: "S",
              sku: "tee-s",
              options: { Size: "S" },
              manage_inventory: true,
              inventory_items: [
                { inventory_item_id: inventoryItemId, required_quantity: 1 },
              ],
              prices: [{ currency_code: "usd", amount: PRICE }],
            },
          ],
        })
      ).product.variants[0].id

      await dbUtils.snapshot()
    })

    const stock = (stocked_quantity: number) =>
      post(`inventory-items/${inventoryItemId}/location-levels/${locationId}`, {
        stocked_quantity,
      })

    const createShippingOption = async () => {
      const { shipping_profile } = await post("shipping-profiles", {
        name: "Default",
        type: "default",
      })
      const { stock_location } = await post(
        `stock-locations/${locationId}/fulfillment-sets?fields=*fulfillment_sets`,
        { name: "Deliveries", type: "shipping" }
      )
      const { fulfillment_set } = await post(
        `fulfillment-sets/${stock_location.fulfillment_sets[0].id}/service-zones`,
        { name: "US", geo_zones: [{ type: "country", country_code: "us" }] }
      )
      await post(`stock-locations/${locationId}/fulfillment-providers`, {
        add: ["manual_test-provider"],
      })
      const { shipping_option } = await post("shipping-options", {
        name: "Standard",
        service_zone_id: fulfillment_set.service_zones[0].id,
        shipping_profile_id: shipping_profile.id,
        provider_id: "manual_test-provider",
        price_type: "flat",
        type: { label: "Standard", description: "Standard", code: "standard" },
        prices: [{ currency_code: "usd", amount: 50 }],
        rules: [],
      })
      return shipping_option.id as string
    }

    type Limits = { limit?: number; budget?: Record<string, unknown> }

    const createCode = async (
      code: string,
      { limit, budget }: Limits = {},
      more: object = {}
    ) => {
      const campaign = budget
        ? (
            await post("campaigns", {
              name: code,
              campaign_identifier: code,
              budget,
            })
          ).campaign
        : undefined
      const { promotion } = await post("promotions", {
        code,
        type: "standard",
        status: PromotionStatus.ACTIVE,
        is_automatic: false,
        ...(limit ? { limit } : {}),
        ...(campaign ? { campaign_id: campaign.id } : {}),
        application_method: {
          target_type: "items",
          type: "fixed",
          allocation: "across",
          currency_code: "usd",
          value: OFF,
        },
        ...more,
      })
      return { id: promotion.id as string, campaignId: campaign?.id as string }
    }
    type Code = Awaited<ReturnType<typeof createCode>>

    /** All that a promotion was counted in. */
    const usesOf = async ({ id, campaignId }: Code) => {
      const service = getContainer().resolve(Modules.PROMOTION)
      const promotion = await service.retrievePromotion(id)
      const [campaign] = campaignId
        ? await service.listCampaigns(
            { id: [campaignId] },
            { relations: ["budget", "budget.usages"] }
          )
        : []
      return {
        used: Number(promotion.used ?? 0),
        budget: Number(campaign?.budget?.used ?? 0),
        people: Object.fromEntries(
          (campaign?.budget?.usages ?? []).map(({ attribute_value, used }) => [
            attribute_value,
            Number(used),
          ])
        ),
      }
    }
    const NONE = { used: 0, budget: 0, people: {} }

    const draftBody = (email: string) => ({
      email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      shipping_address: { country_code: "us", address_1: "Main 1" },
      items: [{ variant_id: variantId, quantity: 1 }],
    })
    const begin = (id: string) => post(`draft-orders/${id}/edit`)
    const confirm = async (id: string) => {
      await post(`draft-orders/${id}/edit/request`)
      await post(`draft-orders/${id}/edit/confirm`)
    }
    const read = async (id: string) =>
      (
        await api.get(
          `/admin/orders/${id}?fields=id,status,is_draft_order,total,discount_total,email`,
          adminHeaders
        )
      ).data.order

    /** Both ways a merchant puts a code on a draft. */
    const making: Record<
      string,
      (codes: string[], email?: string, more?: object) => Promise<string>
    > = {
      "made with it": async (promo_codes, email = BUYER, more = {}) =>
        (
          await post("draft-orders", {
            ...draftBody(email),
            promo_codes,
            ...more,
          })
        ).draft_order.id,
      "that got it in an edit": async (
        promo_codes,
        email = BUYER,
        more = {}
      ) => {
        const { id } = (
          await post("draft-orders", { ...draftBody(email), ...more })
        ).draft_order
        await begin(id)
        await post(`draft-orders/${id}/edit/promotions`, { promo_codes })
        await confirm(id)
        return id
      },
    }
    const draft = making["that got it in an edit"]
    const convert = (id: string) =>
      answer(
        api.post(`/admin/draft-orders/${id}/convert-to-order`, {}, adminHeaders)
      )

    const cart = async (promo_codes: string[], email = BUYER) =>
      (
        await store("carts", {
          currency_code: "usd",
          region_id: regionId,
          sales_channel_id: salesChannelId,
          email,
          items: [{ variant_id: variantId, quantity: 1 }],
          promo_codes,
        })
      ).cart
    const pay = async (cartId: string) => {
      const { payment_collection } = await store("payment-collections", {
        cart_id: cartId,
      })
      await store(
        `payment-collections/${payment_collection.id}/payment-sessions`,
        { provider_id: "pp_system_default" }
      )
      return () =>
        answer(api.post(`/store/carts/${cartId}/complete`, {}, storeHeaders))
    }
    const buy = async (promo_codes: string[], email = BUYER) => {
      const { id, discount_total } = await cart(promo_codes, email)
      expect(discount_total).toEqual(OFF * promo_codes.length)
      const { data } = await (await pay(id))()
      expect(data.type).toEqual("order")
    }

    const PERSON = {
      type: "use_by_attribute",
      attribute: "customer_email",
      limit: 1,
    }
    /** Each lets one purchase through. The words the merchant is told. */
    const oneLeft: [string, Limits, string][] = [
      ["once per person", { budget: PERSON }, "has no uses left for this customer"],
      ["with a total limit", { limit: 1 }, "has no uses left"],
      [
        "of a campaign with so many uses",
        { budget: { type: "usage", limit: 1 } },
        "has no uses left",
      ],
      [
        "of a campaign with so much money",
        { budget: { type: "spend", currency_code: "usd", limit: OFF * 1.5 } },
        "has no budget left for this discount",
      ],
      [
        "with so much money per person",
        {
          budget: {
            type: "spend_by_attribute",
            attribute: "customer_email",
            currency_code: "usd",
            limit: OFF * 1.5,
          },
        },
        "has no uses left for this customer",
      ],
    ]

    describe("Admin Draft Orders API: the uses of a draft's codes", () => {
      describe.each(oneLeft)("a code %s", (_, limits, words) => {
        it.each(Object.keys(making))(
          "counts on a draft %s once it's an order, as in the shop",
          async (way) => {
            const mine = await createCode("MINE", limits)
            const shops = await createCode("SHOPS", limits)
            await buy(["SHOPS"])

            const id = await making[way](["MINE"])
            expect((await read(id)).discount_total).toEqual(OFF)
            expect(await usesOf(mine)).toEqual(NONE)

            expect((await convert(id)).status).toEqual(200)
            expect(await usesOf(mine)).toEqual(await usesOf(shops))
            expect((await read(id)).total).toEqual(PRICE - OFF)
            expect((await cart(["MINE"])).discount_total).toEqual(0)
          }
        )

        it("used up in the shop since, refuses to become an order and says which code", async () => {
          const code = await createCode("ONCE", limits)
          const id = await draft(["ONCE"])
          await buy(["ONCE"])
          const before = await usesOf(code)

          const { status, data } = await convert(id)

          expect(status).toEqual(400)
          expect(data).toMatchObject({
            type: "not_allowed",
            message: `Promotion ONCE ${words}.`,
          })
          expect(await read(id)).toMatchObject({
            status: "draft",
            is_draft_order: true,
            total: PRICE - OFF,
          })
          expect(await usesOf(code)).toEqual(before)
        })

        it("used up since, gives nothing once the draft is edited, and the draft says its new total", async () => {
          const code = await createCode("ONCE", limits)
          const id = await draft(["ONCE"])
          await buy(["ONCE"])
          const before = await usesOf(code)

          await begin(id)
          await post(`draft-orders/${id}/edit/items`, {
            items: [{ variant_id: variantId, quantity: 1 }],
          })
          await confirm(id)
          expect(await read(id)).toMatchObject({
            status: "draft",
            total: PRICE * 2,
            discount_total: 0,
          })

          expect((await convert(id)).status).toEqual(200)
          expect((await read(id)).total).toEqual(PRICE * 2)
          expect(await usesOf(code)).toEqual(before)
        })

        it("on two drafts, counts for the first one only", async () => {
          const code = await createCode("ONCE", limits)
          const [first, second] = [await draft(["ONCE"]), await draft(["ONCE"])]

          expect((await convert(first)).status).toEqual(200)
          const after = await usesOf(code)
          expect((await convert(second)).status).toEqual(400)
          expect(await usesOf(code)).toEqual(after)
        })

        it("two drafts at the same moment don't both pass", async () => {
          const code = await createCode("ONCE", limits)
          const ids = [await draft(["ONCE"]), await draft(["ONCE"])]

          const answers = await Promise.all(ids.map(convert))

          expect(answers.map(({ status }) => status).sort()).toEqual([200, 400])
          const orders = await Promise.all(ids.map(read))
          expect(
            orders.filter(({ is_draft_order }) => !is_draft_order)
          ).toHaveLength(1)
          expect(await usesOf(code)).toMatchObject(
            limits.limit
              ? { used: 1 }
              : {
                  budget: String(limits.budget!.type).startsWith("spend")
                    ? OFF
                    : 1,
                }
          )
        })

        it("a draft and a cart at the same moment don't both pass", async () => {
          await createCode("ONCE", limits)
          const id = await draft(["ONCE"])
          const complete = await pay((await cart(["ONCE"])).id)

          const [converted, bought] = await Promise.all([
            convert(id),
            complete(),
          ])

          expect(
            [converted.status === 200, bought.data.type === "order"].filter(
              Boolean
            )
          ).toHaveLength(1)
        })
      })

      describe("the person", () => {
        it("is the same one however their email is written", async () => {
          const code = await createCode("ONCE", { budget: PERSON })
          const id = await draft(["ONCE"], "Buyer@Test.com")
          expect((await convert(id)).status).toEqual(200)

          expect((await usesOf(code)).people).toEqual({ [BUYER]: 1 })
          expect((await cart(["ONCE"])).discount_total).toEqual(0)
          expect((await cart(["ONCE"], "BUYER@test.com")).discount_total).toEqual(
            0
          )
          expect((await cart(["ONCE"], OTHER)).discount_total).toEqual(OFF)
        })

        it("is the same one in a draft written otherwise than in the shop", async () => {
          await createCode("ONCE", { budget: PERSON })
          const id = await draft(["ONCE"], "Buyer@Test.com")
          await buy(["ONCE"])
          expect((await convert(id)).status).toEqual(400)
        })

        it("is who the draft is for when it becomes an order", async () => {
          const code = await createCode("ONCE", { budget: PERSON })
          const id = await draft(["ONCE"], OTHER)
          await buy(["ONCE"])
          await post(`draft-orders/${id}`, { email: BUYER })

          expect((await convert(id)).status).toEqual(400)
          await post(`draft-orders/${id}`, { email: OTHER })
          expect((await convert(id)).status).toEqual(200)
          expect((await usesOf(code)).people).toEqual({ [BUYER]: 1, [OTHER]: 1 })
        })

        it("counts by their account when the code does", async () => {
          const code = await createCode("ONCE", {
            budget: { ...PERSON, attribute: "customer_id" },
          })
          const { customer } = await post("customers", { email: OTHER })
          const ofAccount = () =>
            draft(["ONCE"], OTHER, { customer_id: customer.id })
          const [first, second] = [await ofAccount(), await ofAccount()]

          expect((await convert(first)).status).toEqual(200)
          expect((await usesOf(code)).people).toEqual({ [customer.id]: 1 })
          expect((await convert(second)).status).toEqual(400)
        })
      })

      it("an automatic promotion counts too", async () => {
        const automatic = await createCode(
          "ALONE",
          { budget: { type: "usage", limit: 1 } },
          { is_automatic: true }
        )
        const [first, second] = [
          await making["made with it"]([]),
          await making["made with it"]([]),
        ]
        expect((await read(first)).discount_total).toEqual(OFF)

        expect((await convert(first)).status).toEqual(200)
        expect((await usesOf(automatic)).budget).toEqual(1)
        expect((await convert(second)).data.message).toEqual(
          "Promotion ALONE has no uses left."
        )
      })

      it("counts once when converted twice at once", async () => {
        const code = await createCode("OFF", { limit: 5, budget: PERSON })
        const id = await draft(["OFF"])
        await Promise.all([convert(id), convert(id)])
        expect((await read(id)).is_draft_order).toEqual(false)
        expect(await usesOf(code)).toEqual({
          used: 1,
          budget: 1,
          people: { [BUYER]: 1 },
        })
      })

      it("counts nothing when the draft can't become an order for something else", async () => {
        const code = await createCode("OFF", { limit: 5, budget: PERSON })
        const id = await draft(["OFF"])
        await stock(0)

        expect((await convert(id)).status).toBeGreaterThanOrEqual(400)
        expect(await usesOf(code)).toEqual(NONE)

        await stock(10)
        expect((await convert(id)).status).toEqual(200)
        expect((await usesOf(code)).used).toEqual(1)
      })

      it("a draft that is edited or deleted counts nothing", async () => {
        const code = await createCode("OFF", { limit: 1, budget: PERSON })
        const edited = await draft(["OFF"])
        await begin(edited)
        await post(`draft-orders/${edited}/edit/items`, {
          items: [{ variant_id: variantId, quantity: 1 }],
        })
        await confirm(edited)
        await api.delete(`/admin/draft-orders/${edited}`, adminHeaders)

        expect(await usesOf(code)).toEqual(NONE)
        await buy(["OFF"])
      })

      it("a used code taken off the draft lets it through, with a discount by hand", async () => {
        const code = await createCode("ONCE", { budget: PERSON })
        const id = await draft(["ONCE"])
        await buy(["ONCE"])
        const before = await usesOf(code)
        expect((await convert(id)).status).toEqual(400)

        const { items } = (
          await api.get(`/admin/draft-orders/${id}`, adminHeaders)
        ).data.draft_order
        await begin(id)
        await api.delete(`/admin/draft-orders/${id}/edit/promotions`, {
          ...adminHeaders,
          data: { promo_codes: ["ONCE"] },
        })
        await post(`draft-orders/${id}/edit/items/item/${items[0].id}`, {
          quantity: 1,
          unit_price: PRICE - OFF,
        })
        await confirm(id)

        expect((await convert(id)).status).toEqual(200)
        expect((await read(id)).total).toEqual(PRICE - OFF)
        expect(await usesOf(code)).toEqual(before)
      })

      it("a used shipping code taken off the draft lets it through too", async () => {
        await createCode(
          "SHIP",
          { limit: 1 },
          {
            application_method: {
              target_type: "shipping_methods",
              type: "percentage",
              allocation: "across",
              value: 100,
            },
          }
        )
        const shipping_option_id = await createShippingOption()
        const withShipping = () =>
          making["made with it"](["SHIP"], BUYER, {
            shipping_methods: [
              { name: "Standard", shipping_option_id, amount: 50 },
            ],
          })
        const [first, second] = [await withShipping(), await withShipping()]
        expect((await read(second)).total).toEqual(PRICE)
        expect((await convert(first)).status).toEqual(200)
        expect((await convert(second)).status).toEqual(400)

        await begin(second)
        await api.delete(`/admin/draft-orders/${second}/edit/promotions`, {
          ...adminHeaders,
          data: { promo_codes: ["SHIP"] },
        })
        await confirm(second)

        expect((await convert(second)).status).toEqual(200)
        expect((await read(second)).total).toEqual(PRICE + 50)
      })

      const markAsPaid = async (id: string) => {
        const [collection] = (
          await api.get(
            `/admin/orders/${id}?fields=id,payment_collections.id`,
            adminHeaders
          )
        ).data.order.payment_collections
        const { payment_collection } = await post(
          `payment-collections/${collection.id}/mark-as-paid`,
          { order_id: id }
        )
        return payment_collection.payments[0].id as string
      }

      it("a draft already paid becomes an order, over the limit", async () => {
        const code = await createCode("ONCE", { limit: 1 })
        const id = await draft(["ONCE"])
        await markAsPaid(id)
        await buy(["ONCE"])

        expect((await convert(id)).status).toEqual(200)
        expect((await usesOf(code)).used).toEqual(2)
      })

      it("one whose money went back is as if it was never paid", async () => {
        const code = await createCode("ONCE", { limit: 1 })
        const id = await draft(["ONCE"])
        const payment = await markAsPaid(id)
        await post(`payments/${payment}/refund`, { amount: PRICE - OFF })
        await buy(["ONCE"])

        expect((await convert(id)).status).toEqual(400)
        expect((await usesOf(code)).used).toEqual(1)
      })

      // A draft nobody changes becomes an order at the total it had.
      it("one switched off since still counts, and still has its limit", async () => {
        const code = await createCode("OFF", { limit: 1 })
        const [first, second] = [await draft(["OFF"]), await draft(["OFF"])]
        await post(`promotions/${code.id}`, { status: PromotionStatus.INACTIVE })

        expect((await convert(first)).status).toEqual(200)
        expect((await read(first)).total).toEqual(PRICE - OFF)
        expect((await usesOf(code)).used).toEqual(1)
        expect((await convert(second)).status).toEqual(400)
      })

      it("one deleted since doesn't count for another with its code", async () => {
        const old = await createCode("OFF", { limit: 1 })
        const id = await draft(["OFF"])
        await api.delete(`/admin/promotions/${old.id}`, adminHeaders)
        const again = await createCode("OFF", { limit: 1 })

        expect((await convert(id)).status).toEqual(200)
        expect((await read(id)).total).toEqual(PRICE - OFF)
        expect(await usesOf(again)).toEqual(NONE)
      })

      it("keeps on the order what was counted, and for whom", async () => {
        const code = await createCode("ONCE", { limit: 5, budget: PERSON })
        await createCode("FREE", {}, { metadata: { combines_with: ["code"] } })
        const counted = await draft(["ONCE"])
        const open = await draft(["FREE"])
        await convert(counted)
        await convert(open)
        const kept = (order_id: string) =>
          getContainer()
            .resolve(Modules.ORDER)
            .listOrderChangeActions({ order_id, action: "PROMOTION_USE" })

        const { budget } = await getContainer()
          .resolve(Modules.PROMOTION)
          .retrieveCampaign(code.campaignId, { relations: ["budget"] })
        expect(await kept(counted)).toEqual([
          expect.objectContaining({
            applied: true,
            version: null,
            order_change_id: null,
            details: {
              uses: [
                {
                  promotion_id: code.id,
                  code: "ONCE",
                  amount: OFF,
                  limit: true,
                  budget_id: budget!.id,
                },
              ],
              customer_id: expect.any(String),
              customer_email: BUYER,
            },
          }),
        ])
        expect(await kept(open)).toEqual([])
      })
    })
  },
})
