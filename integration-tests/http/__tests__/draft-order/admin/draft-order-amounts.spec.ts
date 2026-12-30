import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PromotionStatus } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createDraftOrderStore } from "../../fixtures/draft-order"

jest.setTimeout(300000)

/** What the draft's page asks for (`routes/draft-orders/[id]/page.tsx`). */
const PAGE_FIELDS =
  "+customer.*,+sales_channel.*,+region.*,+email,+items.*,+items.variant.*,+items.variant.product.*,+items.variant.product.shipping_profile.*,+items.variant.options.*,+currency_code,+promotions.*"

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("Admin Draft Orders API: the amounts of a draft made in edits", () => {
      const post = async (path: string, body: object = {}) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data
      const read = async (path: string) =>
        (await api.get(`/admin/${path}`, adminHeaders)).data.order

      /** As the chat makes it: an empty draft, then its products, shipping and code. */
      const createDraft = async (taxesIn: boolean) => {
        const { regionId, salesChannelId, standardId, variantId } =
          await createDraftOrderStore({
            api,
            price: 1290,
            shipping: { standard: 390, express: 500 },
            automatic_taxes: true,
          })
        await post("tax-regions", {
          country_code: "us",
          provider_id: "tp_system",
          default_tax_rate: { name: "IVA", code: "iva", rate: 22 },
        })
        await post("price-preferences", {
          attribute: "currency_code",
          value: "usd",
          is_tax_inclusive: taxesIn,
        })
        await post("promotions", {
          code: "PRIMERA10",
          type: "standard",
          status: PromotionStatus.ACTIVE,
          is_tax_inclusive: taxesIn,
          application_method: {
            target_type: "items",
            type: "percentage",
            allocation: "across",
            value: 10,
          },
        })

        const { id } = (
          await post("draft-orders", {
            email: "buyer@test.com",
            region_id: regionId,
            sales_channel_id: salesChannelId,
            shipping_address: { country_code: "us", address_1: "Main 1" },
          })
        ).draft_order
        await post(`draft-orders/${id}/edit`)
        await post(`draft-orders/${id}/edit/items`, {
          items: [{ variant_id: variantId, quantity: 3 }],
        })
        await post(`draft-orders/${id}/edit/shipping-methods`, {
          shipping_option_id: standardId,
        })
        await post(`draft-orders/${id}/edit/promotions`, {
          promo_codes: ["PRIMERA10"],
        })
        await post(`draft-orders/${id}/edit/request`)
        await post(`draft-orders/${id}/edit/confirm`)
        return id as string
      }

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, getContainer())
      })

      it("gives its page every amount with its taxes, and they add up", async () => {
        const id = await createDraft(true)
        const draft = await read(`orders/${id}?fields=${encodeURIComponent(PAGE_FIELDS)}`)

        expect(draft.items.map((item) => item.is_tax_inclusive)).toEqual([true])
        expect(
          draft.shipping_methods.map((method) => method.is_tax_inclusive)
        ).toEqual([true])
        expect(draft.items[0].original_total).toBe(3870)
        expect({
          subtotal: draft.original_item_total,
          shipping: draft.original_shipping_total,
          discount: draft.discount_total,
          total: draft.total,
        }).toEqual({
          subtotal: 3870,
          shipping: 390,
          discount: expect.closeTo(387, 6),
          total: expect.closeTo(3873, 6),
        })
      })

      it("gives its page the taxes before the discount when the prices don't have them", async () => {
        const id = await createDraft(false)
        const draft = await read(`orders/${id}?fields=${encodeURIComponent(PAGE_FIELDS)}`)

        expect(draft.items.map((item) => item.is_tax_inclusive)).toEqual([false])
        expect(
          draft.item_subtotal +
            draft.shipping_subtotal -
            draft.discount_total +
            draft.original_tax_total
        ).toBeCloseTo(draft.total, 6)
        expect(draft.total).toBeCloseTo((3870 - 387 + 390) * 1.22, 6)
      })

      // The order's activity reads its first version for what it was placed for.
      it("tells its first version, empty, from an order's", async () => {
        const id = await createDraft(true)
        await post(`draft-orders/${id}/convert-to-order`)
        const first = await read(
          `orders/${id}?version=1&fields=created_at,total,currency_code,items.id`
        )
        const now = await read(
          `orders/${id}?fields=created_at,total,currency_code,items.id`
        )

        expect({ items: first.items, total: first.total }).toEqual({
          items: [],
          total: 0,
        })
        expect(now.items).toHaveLength(1)
        expect(now.total).toBeCloseTo(3873, 6)
      })
    })
  },
})
