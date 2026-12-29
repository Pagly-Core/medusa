import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductStatus, PromotionStatus } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(300000)

const PRICE = 1500
const SHIPPING = 5
const EXPRESS = 10

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    // A link outlives the promotion it is to: the draft reads its promotion back as an empty entry.
    describe("Admin Draft Orders API: a draft whose promotion stopped working since", () => {
      let regionId: string
      let salesChannelId: string
      let variantId: string
      let standardId: string
      let expressId: string

      const post = async (path: string, body: object = {}) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data
      const remove = async (path: string) =>
        (await api.delete(`/admin/${path}`, adminHeaders)).data

      beforeAll(async () => {
        await createAdminUser(dbConnection, adminHeaders, getContainer())
        regionId = (
          await post("regions", {
            name: "US",
            currency_code: "usd",
            countries: ["us"],
            automatic_taxes: false,
          })
        ).region.id
        salesChannelId = (await post("sales-channels", { name: "Web" }))
          .sales_channel.id
        const location = (await post("stock-locations", { name: "Depot" }))
          .stock_location.id
        const profile = (
          await post("shipping-profiles", { name: "Default", type: "default" })
        ).shipping_profile.id
        const [{ id: setId }] = (
          await post(
            `stock-locations/${location}/fulfillment-sets?fields=*fulfillment_sets`,
            { name: "Deliveries", type: "shipping" }
          )
        ).stock_location.fulfillment_sets
        const [{ id: zoneId }] = (
          await post(`fulfillment-sets/${setId}/service-zones`, {
            name: "US",
            geo_zones: [{ type: "country", country_code: "us" }],
          })
        ).fulfillment_set.service_zones
        await post(`stock-locations/${location}/fulfillment-providers`, {
          add: ["manual_test-provider"],
        })
        await post(`stock-locations/${location}/sales-channels`, {
          add: [salesChannelId],
        })
        const option = async (name: string, amount: number) =>
          (
            await post("shipping-options", {
              name,
              service_zone_id: zoneId,
              shipping_profile_id: profile,
              provider_id: "manual_test-provider",
              price_type: "flat",
              type: { label: name, description: name, code: name },
              prices: [{ currency_code: "usd", amount }],
              rules: [],
            })
          ).shipping_option.id
        standardId = await option("standard", SHIPPING)
        expressId = await option("express", EXPRESS)
        variantId = (
          await post("products", {
            title: "Tee",
            status: ProductStatus.PUBLISHED,
            shipping_profile_id: profile,
            options: [{ title: "Size", values: ["S"] }],
            sales_channels: [{ id: salesChannelId }],
            variants: [
              {
                title: "S",
                options: { Size: "S" },
                manage_inventory: false,
                prices: [{ currency_code: "usd", amount: PRICE }],
              },
            ],
          })
        ).product.variants[0].id

        await dbUtils.snapshot()
      })

      const createCode = async (code: string, value: number) =>
        (
          await post("promotions", {
            code,
            type: "standard",
            status: PromotionStatus.ACTIVE,
            application_method: {
              target_type: "items",
              type: "percentage",
              allocation: "across",
              value,
            },
          })
        ).promotion.id as string

      const stops = {
        deleted: (id: string) => remove(`promotions/${id}`),
        "switched off": (id: string) =>
          post(`promotions/${id}`, { status: PromotionStatus.INACTIVE }),
      }
      const kinds = Object.keys(stops) as (keyof typeof stops)[]

      /** Two units at 10% off and one way to ship; its code stopped working since. */
      const draftWith = async (kind: keyof typeof stops, others: string[] = []) => {
        const promotionId = await createCode("OFF", 10)
        const { draft_order } = await post("draft-orders", {
          email: "buyer@test.com",
          region_id: regionId,
          sales_channel_id: salesChannelId,
          items: [{ variant_id: variantId, quantity: 2 }],
          shipping_methods: [
            { shipping_option_id: standardId, name: "standard", amount: SHIPPING },
          ],
          promo_codes: ["OFF", ...others],
        })
        await stops[kind](promotionId)
        return draft_order.id as string
      }

      const read = async (id: string) => {
        const { draft_order } = (
          await api.get(
            `/admin/draft-orders/${id}?fields=id,total,discount_total,*items,*shipping_methods,*promotions`,
            adminHeaders
          )
        ).data
        return draft_order
      }
      const totalsOf = async (id: string) => {
        const { total, discount_total } = await read(id)
        return [total, discount_total]
      }

      const begin = (id: string) => post(`draft-orders/${id}/edit`)
      const confirm = async (id: string) => {
        await post(`draft-orders/${id}/edit/request`)
        await post(`draft-orders/${id}/edit/confirm`)
      }
      const addProduct = (id: string) =>
        post(`draft-orders/${id}/edit/items`, {
          items: [{ variant_id: variantId, quantity: 1 }],
        })
      const addExpress = (id: string) =>
        post(`draft-orders/${id}/edit/shipping-methods`, {
          shipping_option_id: expressId,
        })
      /** What the edit added, by the id of the action that did. */
      const added = (
        { draft_order_preview: { items, shipping_methods } },
        action: string
      ): string =>
        [...items, ...shipping_methods]
          .flatMap((line) => line.actions ?? [])
          .find((one) => one.action === action).id

      const ITEMS = 2 * PRICE
      // Each of the edit's changes works the draft's discounts out again: this one gives nothing any more.
      const changes: [string, number, (id: string) => Promise<unknown>][] = [
        ["a product added", ITEMS + PRICE + SHIPPING, addProduct],
        [
          "a product's quantity",
          ITEMS + PRICE + SHIPPING,
          async (id) =>
            post(
              `draft-orders/${id}/edit/items/item/${(await read(id)).items[0].id}`,
              { quantity: 3 }
            ),
        ],
        [
          "the quantity of a product just added",
          ITEMS + 2 * PRICE + SHIPPING,
          async (id) =>
            post(
              `draft-orders/${id}/edit/items/${added(await addProduct(id), "ITEM_ADD")}`,
              { quantity: 2 }
            ),
        ],
        [
          "a product just added taken off",
          ITEMS + SHIPPING,
          async (id) =>
            remove(
              `draft-orders/${id}/edit/items/${added(await addProduct(id), "ITEM_ADD")}`
            ),
        ],
        ["a way to ship added", ITEMS + SHIPPING + EXPRESS, addExpress],
        [
          "the price of its way to ship",
          ITEMS + 20,
          async (id) =>
            post(
              `draft-orders/${id}/edit/shipping-methods/method/${
                (await read(id)).shipping_methods[0].id
              }`,
              { shipping_option_id: standardId, custom_amount: 20 }
            ),
        ],
        [
          "the price of a way to ship just added",
          ITEMS + SHIPPING + 30,
          async (id) =>
            post(
              `draft-orders/${id}/edit/shipping-methods/${added(
                await addExpress(id),
                "SHIPPING_ADD"
              )}`,
              { shipping_option_id: expressId, custom_amount: 30 }
            ),
        ],
        [
          "a way to ship just added taken off",
          ITEMS + SHIPPING,
          async (id) =>
            remove(
              `draft-orders/${id}/edit/shipping-methods/${added(
                await addExpress(id),
                "SHIPPING_ADD"
              )}`
            ),
        ],
        [
          "its way to ship taken off",
          ITEMS,
          async (id) =>
            remove(
              `draft-orders/${id}/edit/shipping-methods/method/${
                (await read(id)).shipping_methods[0].id
              }`
            ),
        ],
      ]

      it.each(
        kinds.flatMap((kind) =>
          changes.map(([what, total, change]) => [kind, what, total, change] as const)
        )
      )("%s: %s is saved, without the discount", async (kind, _what, total, change) => {
        const id = await draftWith(kind)
        expect(await totalsOf(id)).toEqual([ITEMS * 0.9 + SHIPPING, ITEMS * 0.1])

        await begin(id)
        await change(id)
        await confirm(id)

        expect(await totalsOf(id)).toEqual([total, 0])
      })

      it.each(kinds)(
        "%s: a code beside it that still works keeps working",
        async (kind) => {
          await createCode("STAYS", 20)
          const id = await draftWith(kind, ["STAYS"])

          await begin(id)
          await addProduct(id)
          await confirm(id)

          const units = ITEMS + PRICE
          expect(await totalsOf(id)).toEqual([units * 0.8 + SHIPPING, units * 0.2])
        }
      )

      it.each(kinds)("%s: another code takes its place", async (kind) => {
        const id = await draftWith(kind)
        await createCode("NEW", 20)

        await begin(id)
        await post(`draft-orders/${id}/edit/promotions`, { promo_codes: ["NEW"] })
        await confirm(id)

        expect(await totalsOf(id)).toEqual([ITEMS * 0.8 + SHIPPING, ITEMS * 0.2])
      })

      it.each(kinds)(
        "%s: an edit that is canceled leaves the draft as it was, for the next one too",
        async (kind) => {
          await createCode("STAYS", 20)
          await createCode("NEW", 50)
          const id = await draftWith(kind, ["STAYS"])
          const before = await read(id)
          const codes = (draft) =>
            draft.promotions.flatMap((one) => (one ? [one.code] : [])).sort()

          await begin(id)
          await addProduct(id)
          await api.delete(`/admin/draft-orders/${id}/edit/promotions`, {
            ...adminHeaders,
            data: { promo_codes: ["STAYS"] },
          })
          await post(`draft-orders/${id}/edit/promotions`, { promo_codes: ["NEW"] })
          await remove(`draft-orders/${id}/edit`)

          const after = await read(id)
          expect([after.total, after.discount_total]).toEqual([
            before.total,
            before.discount_total,
          ])
          expect(codes(after)).toEqual(codes(before))

          await begin(id)
          await addProduct(id)
          await confirm(id)
          const units = ITEMS + PRICE
          expect(await totalsOf(id)).toEqual([units * 0.8 + SHIPPING, units * 0.2])
        }
      )

      it.each(kinds)(
        "%s: the only code of a draft whose edit was canceled gives nothing in the next one",
        async (kind) => {
          const id = await draftWith(kind)

          await begin(id)
          await addProduct(id)
          await remove(`draft-orders/${id}/edit`)
          expect(await totalsOf(id)).toEqual([ITEMS * 0.9 + SHIPPING, ITEMS * 0.1])

          await begin(id)
          await addProduct(id)
          await confirm(id)
          expect(await totalsOf(id)).toEqual([ITEMS + PRICE + SHIPPING, 0])
        }
      )

      it.each(kinds)(
        "%s: left as it is, it becomes an order at the total it had",
        async (kind) => {
          const id = await draftWith(kind)

          await post(`draft-orders/${id}/convert-to-order`)

          const { order } = (
            await api.get(
              `/admin/orders/${id}?fields=id,total,discount_total`,
              adminHeaders
            )
          ).data
          expect([order.total, order.discount_total]).toEqual([
            ITEMS * 0.9 + SHIPPING,
            ITEMS * 0.1,
          ])
        }
      )
    })
  },
})
