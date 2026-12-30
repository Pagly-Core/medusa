import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PromotionStatus } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createDraftOrderStore } from "../../fixtures/draft-order"

jest.setTimeout(300000)

const PRICE = 1500
const ITEMS = 2 * PRICE
const SHIPPING = 5
const EXPRESS = 10

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Admin Draft Orders API: the discounts of a draft's shipping", () => {
      let store: Awaited<ReturnType<typeof createDraftOrderStore>>

      const post = async (path: string, body: object = {}) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data
      const remove = async (path: string, data?: object) =>
        (await api.delete(`/admin/${path}`, { ...adminHeaders, data })).data

      const createPromotion = async (
        code: string,
        application_method: object,
        is_automatic = false
      ) =>
        (
          await post("promotions", {
            code,
            type: "standard",
            status: PromotionStatus.ACTIVE,
            is_automatic,
            application_method: { type: "percentage", ...application_method },
          })
        ).promotion.id as string
      const shippingOff = (value: number) => ({
        target_type: "shipping_methods",
        allocation: "across",
        value,
      })
      const itemsOff = (value: number) => ({
        target_type: "items",
        allocation: "across",
        value,
      })

      beforeAll(async () => {
        await createAdminUser(dbConnection, adminHeaders, getContainer())
        store = await createDraftOrderStore({
          api,
          price: PRICE,
          shipping: { standard: SHIPPING, express: EXPRESS },
        })
        await dbUtils.snapshot()
      })

      const createDraft = async (promo_codes: string[] = []) =>
        (
          await post("draft-orders", {
            email: "buyer@test.com",
            region_id: store.regionId,
            sales_channel_id: store.salesChannelId,
            items: [{ variant_id: store.variantId, quantity: 2 }],
            shipping_methods: [
              {
                shipping_option_id: store.standardId,
                name: "standard",
                amount: SHIPPING,
              },
            ],
            promo_codes,
          })
        ).draft_order.id as string

      const read = async (id: string) => {
        const { draft_order } = (
          await api.get(
            `/admin/draft-orders/${id}?fields=id,total,*items.adjustments,*shipping_methods,*shipping_methods.adjustments`,
            adminHeaders
          )
        ).data
        return {
          total: draft_order.total,
          shipping: draft_order.shipping_methods
            .map(({ amount, adjustments }) => [
              amount,
              ...adjustments.map((one) => `${one.code} ${one.amount}`),
            ])
            .sort(([a], [b]) => a - b),
        }
      }

      const begin = (id: string) => post(`draft-orders/${id}/edit`)
      const cancel = (id: string) => remove(`draft-orders/${id}/edit`)
      const confirm = async (id: string) => {
        await post(`draft-orders/${id}/edit/request`)
        await post(`draft-orders/${id}/edit/confirm`)
      }
      const addProduct = (id: string) =>
        post(`draft-orders/${id}/edit/items`, {
          items: [{ variant_id: store.variantId, quantity: 1 }],
        })
      const addExpress = (id: string) =>
        post(`draft-orders/${id}/edit/shipping-methods`, {
          shipping_option_id: store.expressId,
        })
      const add = (id: string, ...promo_codes: string[]) =>
        post(`draft-orders/${id}/edit/promotions`, { promo_codes })
      const takeOff = (id: string, ...promo_codes: string[]) =>
        remove(`draft-orders/${id}/edit/promotions`, { promo_codes })
      const changeShipping = async (id: string, custom_amount: number) => {
        const { draft_order } = (
          await api.get(`/admin/draft-orders/${id}`, adminHeaders)
        ).data
        return post(
          `draft-orders/${id}/edit/shipping-methods/method/${draft_order.shipping_methods[0].id}`,
          { shipping_option_id: store.standardId, custom_amount }
        )
      }

      const stops: [string, (id: string) => Promise<unknown>][] = [
        ["deleted", (id) => remove(`promotions/${id}`)],
        [
          "switched off",
          (id) =>
            post(`promotions/${id}`, { status: PromotionStatus.INACTIVE }),
        ],
      ]

      it.each(stops)(
        "free shipping %s since comes off with the next change",
        async (_, stop) => {
          const promotionId = await createPromotion("FREE", shippingOff(100))
          const id = await createDraft(["FREE"])
          expect(await read(id)).toEqual({
            total: ITEMS,
            shipping: [[SHIPPING, `FREE ${SHIPPING}`]],
          })
          await stop(promotionId)

          await begin(id)
          const { draft_order_preview } = await addProduct(id)
          expect(draft_order_preview.total).toEqual(ITEMS + PRICE + SHIPPING)
          await confirm(id)

          expect(await read(id)).toEqual({
            total: ITEMS + PRICE + SHIPPING,
            shipping: [[SHIPPING]],
          })
        }
      )

      it.each(stops)(
        "free shipping %s since stays when the edit is canceled, or there is none",
        async (_, stop) => {
          const promotionId = await createPromotion("FREE", shippingOff(100))
          const id = await createDraft(["FREE"])
          const before = await read(id)
          await stop(promotionId)

          await begin(id)
          await addProduct(id)
          await cancel(id)
          expect(await read(id)).toEqual(before)

          await post(`draft-orders/${id}/convert-to-order`)
          const { order } = (
            await api.get(`/admin/orders/${id}?fields=id,total`, adminHeaders)
          ).data
          expect(order.total).toEqual(ITEMS)
        }
      )

      it("free shipping that still works stays, once, through edits", async () => {
        await createPromotion("FREE", shippingOff(100))
        const id = await createDraft(["FREE"])

        for (const units of [3, 4]) {
          await begin(id)
          await addProduct(id)
          await addProduct(id)
          const { draft_order_preview } = await post(
            `draft-orders/${id}/edit/items/item/${
              (
                await api.get(`/admin/draft-orders/${id}`, adminHeaders)
              ).data.draft_order.items[0].id
            }`,
            { quantity: units - 2 }
          )
          expect(draft_order_preview.shipping_total).toEqual(0)
          await confirm(id)

          const { shipping } = await read(id)
          expect(shipping).toEqual([[SHIPPING, `FREE ${SHIPPING}`]])
        }
      })

      it("a shipping code added in an edit counts, and taken off it doesn't", async () => {
        await createPromotion("FREE", shippingOff(100))
        const id = await createDraft()

        await begin(id)
        await add(id, "FREE")
        await confirm(id)
        expect(await read(id)).toEqual({
          total: ITEMS,
          shipping: [[SHIPPING, `FREE ${SHIPPING}`]],
        })

        await begin(id)
        await takeOff(id, "FREE")
        await confirm(id)
        expect(await read(id)).toEqual({
          total: ITEMS + SHIPPING,
          shipping: [[SHIPPING]],
        })
      })

      it("follows the shipping's new price", async () => {
        await createPromotion("HALFSHIP", shippingOff(50))
        const id = await createDraft(["HALFSHIP"])

        await begin(id)
        await changeShipping(id, 40)
        await confirm(id)

        expect(await read(id)).toEqual({
          total: ITEMS + 20,
          shipping: [[40, "HALFSHIP 20"]],
        })
      })

      it("a way to ship added in the edit is free too", async () => {
        await createPromotion("FREE", shippingOff(100))
        const id = await createDraft(["FREE"])

        await begin(id)
        const { draft_order_preview } = await addExpress(id)
        expect(draft_order_preview.total).toEqual(ITEMS)
        await confirm(id)

        expect(await read(id)).toEqual({
          total: ITEMS,
          shipping: [
            [SHIPPING, `FREE ${SHIPPING}`],
            [EXPRESS, `FREE ${EXPRESS}`],
          ],
        })

        // And in the edit after it.
        await begin(id)
        await addProduct(id)
        await confirm(id)
        expect((await read(id)).total).toEqual(ITEMS + PRICE)
      })

      it("beside a code for its products, which combine", async () => {
        await createPromotion("FREE", shippingOff(100))
        await createPromotion("TWENTY", itemsOff(20))
        const id = await createDraft(["FREE"])

        await begin(id)
        await add(id, "TWENTY")
        await confirm(id)
        expect((await read(id)).total).toEqual(ITEMS * 0.8)

        await begin(id)
        await takeOff(id, "FREE")
        await confirm(id)
        expect((await read(id)).total).toEqual(ITEMS * 0.8 + SHIPPING)
      })

      it("an automatic one stays when a code is added and taken off", async () => {
        await createPromotion("AUTOSHIP", shippingOff(100), true)
        await createPromotion("TWENTY", itemsOff(20))
        const id = await createDraft()
        const before = await read(id)
        expect(before).toEqual({
          total: ITEMS,
          shipping: [[SHIPPING, `AUTOSHIP ${SHIPPING}`]],
        })

        await begin(id)
        await add(id, "TWENTY")
        await takeOff(id, "TWENTY")
        await confirm(id)

        expect(await read(id)).toEqual(before)
      })

      it("an automatic one on the products can still be taken off a draft with no codes", async () => {
        await createPromotion("AUTO20", itemsOff(20), true)
        const id = await createDraft()
        expect((await read(id)).total).toEqual(ITEMS * 0.8 + SHIPPING)

        await begin(id)
        await takeOff(id, "AUTO20")
        await confirm(id)

        expect((await read(id)).total).toEqual(ITEMS + SHIPPING)
      })

      it("an automatic one stays when the draft's last code is taken off", async () => {
        await createPromotion("AUTOSHIP", shippingOff(100), true)
        await createPromotion("TWENTY", itemsOff(20))
        const id = await createDraft(["TWENTY"])
        expect((await read(id)).total).toEqual(ITEMS * 0.8)

        await begin(id)
        await takeOff(id, "TWENTY")
        await confirm(id)

        expect(await read(id)).toEqual({
          total: ITEMS,
          shipping: [[SHIPPING, `AUTOSHIP ${SHIPPING}`]],
        })
      })
    })
  },
})
