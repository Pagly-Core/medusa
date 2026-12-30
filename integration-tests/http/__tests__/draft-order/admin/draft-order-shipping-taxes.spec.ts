import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createDraftOrderStore } from "../../fixtures/draft-order"

jest.setTimeout(300000)

/** Taxes at 22%, in the price of the product and of the ways to ship. */
const RATE = 22
const PRICE = 1220
const STANDARD = 122
const EXPRESS = 244

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Admin Draft Orders API: the taxes of a draft's shipping", () => {
      let regionId: string
      let salesChannelId: string
      let variantId: string
      let standardId: string
      let expressId: string

      const post = async (path: string, body: object = {}) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data
      const remove = async (path: string) =>
        (await api.delete(`/admin/${path}`, adminHeaders)).data
      const orders = () => getContainer().resolve(Modules.ORDER)

      beforeAll(async () => {
        await createAdminUser(dbConnection, adminHeaders, getContainer())
        ;({ regionId, salesChannelId, standardId, expressId, variantId } =
          await createDraftOrderStore({
            api,
            price: PRICE,
            shipping: { standard: STANDARD, express: EXPRESS },
            automatic_taxes: true,
          }))
        await post("tax-regions", {
          country_code: "us",
          provider_id: "tp_system",
          default_tax_rate: { name: "IVA", code: "iva", rate: RATE },
        })
        await post("price-preferences", {
          attribute: "currency_code",
          value: "usd",
          is_tax_inclusive: true,
        })
        await dbUtils.snapshot()
      })

      const begin = (id: string) => post(`draft-orders/${id}/edit`)
      const cancel = (id: string) => remove(`draft-orders/${id}/edit`)
      const confirm = async (id: string) => {
        await post(`draft-orders/${id}/edit/request`)
        await post(`draft-orders/${id}/edit/confirm`)
      }
      const addProduct = (id: string) =>
        post(`draft-orders/${id}/edit/items`, {
          items: [{ variant_id: variantId, quantity: 1 }],
        })

      const create = async (shipping_methods: object[]) =>
        (
          await post("draft-orders", {
            email: "buyer@test.com",
            region_id: regionId,
            sales_channel_id: salesChannelId,
            shipping_address: { country_code: "us", address_1: "Main 1" },
            items: [{ variant_id: variantId, quantity: 1 }],
            shipping_methods,
          })
        ).draft_order.id as string

      /** Its shipping comes with the draft: the price has no taxes in it. */
      const withTaxesApart = () =>
        create([
          {
            shipping_option_id: standardId,
            name: "standard",
            amount: STANDARD,
          },
        ])
      /** Its shipping is chosen in an edit: the price is the option's, with taxes. */
      const withTaxesIn = async () => {
        const id = await create([])
        await begin(id)
        await post(`draft-orders/${id}/edit/shipping-methods`, {
          shipping_option_id: standardId,
        })
        await confirm(id)
        return id
      }

      const read = async (id: string, entity = "draft-orders") => {
        const data = (
          await api.get(
            `/admin/${entity}/${id}?fields=id,total,tax_total,*shipping_methods,*shipping_methods.tax_lines,*payment_collections`,
            adminHeaders
          )
        ).data
        return data.draft_order ?? data.order
      }
      const methodOf = async (id: string) =>
        (await read(id)).shipping_methods[0].id as string

      const changeShipping = async (id: string, body: object) =>
        post(
          `draft-orders/${id}/edit/shipping-methods/method/${await methodOf(
            id
          )}`,
          body
        )

      const expectTaxes = async (
        id: string,
        {
          shipping,
          taxesIn,
          products = 1,
          entity,
        }: {
          shipping: number
          taxesIn: boolean
          products?: number
          entity?: string
        }
      ) => {
        const { total, tax_total, shipping_methods } = await read(id, entity)
        const rate = RATE / 100
        const shippingTax = taxesIn
          ? shipping - shipping / (1 + rate)
          : shipping * rate

        expect({
          lines: shipping_methods.map(({ tax_lines }) =>
            tax_lines.map(({ code, rate }) => `${code} ${rate}`)
          ),
          amounts: shipping_methods.map(({ amount }) => amount),
        }).toEqual({ lines: [[`iva ${RATE}`]], amounts: [shipping] })
        expect(tax_total).toBeCloseTo(products * 220 + shippingTax, 5)
        expect(total).toBeCloseTo(
          products * PRICE + shipping + (taxesIn ? 0 : shippingTax),
          5
        )
      }

      const kinds: [string, boolean, () => Promise<string>][] = [
        ["whose price has the taxes in it", true, withTaxesIn],
        ["whose price has the taxes apart", false, withTaxesApart],
      ]

      describe.each(kinds)("shipping %s", (_, taxesIn, createDraft) => {
        it("has them once after many edits, canceled and saved", async () => {
          const id = await createDraft()
          let shipping = STANDARD
          await expectTaxes(id, { shipping, taxesIn })

          for (const [amount, isSaved] of [
            [300, false],
            [400, false],
            [500, false],
            [600, true],
            [700, false],
            [800, true],
            [900, true],
            [1000, false],
          ] as const) {
            await begin(id)
            await changeShipping(id, {
              shipping_option_id: standardId,
              custom_amount: amount + 1,
            })
            await changeShipping(id, {
              shipping_option_id: standardId,
              custom_amount: amount,
            })
            await (isSaved ? confirm(id) : cancel(id))
            shipping = isSaved ? amount : shipping
            await expectTaxes(id, { shipping, taxesIn })
          }
        })

        it("changed without a price takes the option's, and goes back when canceled", async () => {
          const id = await createDraft()
          const express = { shipping_option_id: expressId }

          await begin(id)
          await changeShipping(id, express)
          await cancel(id)
          await expectTaxes(id, { shipping: STANDARD, taxesIn })

          await begin(id)
          await changeShipping(id, express)
          await confirm(id)
          // The option's price has the taxes in it, whatever the one before had.
          await expectTaxes(id, { shipping: EXPRESS, taxesIn: true })

          // Back to the first way to ship at a price of its own, and then at the option's.
          await begin(id)
          await changeShipping(id, {
            shipping_option_id: standardId,
            custom_amount: 50,
          })
          await changeShipping(id, { shipping_option_id: standardId })
          await confirm(id)
          await expectTaxes(id, { shipping: STANDARD, taxesIn: true })
        })

        it("has them as before when a change fails halfway", async () => {
          const id = await createDraft()
          await begin(id)
          const methodId = await methodOf(id)
          const fails = jest
            .spyOn(orders(), "addOrderAction")
            .mockRejectedValueOnce(new Error("The action wasn't saved"))
          const { response } = await post(
            `draft-orders/${id}/edit/shipping-methods/method/${methodId}`,
            { shipping_option_id: expressId, custom_amount: 300 }
          ).catch((error) => error)
          expect(fails).toHaveBeenCalledTimes(1)
          fails.mockRestore()
          expect(response.status).toEqual(500)

          await expectTaxes(id, { shipping: STANDARD, taxesIn })
          await cancel(id)
          await expectTaxes(id, { shipping: STANDARD, taxesIn })
        })

        it("keeps its price when only the note changes", async () => {
          const id = await createDraft()
          await begin(id)
          await changeShipping(id, { internal_note: "Rings the bell" })
          await confirm(id)
          await expectTaxes(id, { shipping: STANDARD, taxesIn })
        })

        describe("that had them more than once already", () => {
          const damage = async (id: string) => {
            const line = {
              shipping_method_id: await methodOf(id),
              code: "iva",
              rate: RATE,
            }
            await orders().upsertOrderShippingMethodTaxLines([line, line])
            expect((await read(id)).shipping_methods[0].tax_lines).toHaveLength(
              3
            )
          }
          const payable = async (id: string, entity = "orders") => {
            const { total, payment_collections } = await read(id, entity)
            expect(payment_collections).toHaveLength(1)
            expect(payment_collections[0].amount).toBeCloseTo(total, 5)
          }

          it("has them once as an order, which is charged that", async () => {
            const id = await createDraft()
            await damage(id)
            await post(`draft-orders/${id}/convert-to-order`)
            await expectTaxes(id, {
              shipping: STANDARD,
              taxesIn,
              entity: "orders",
            })
            await payable(id)
          })

          it("has them once as an order, also when an edit was saved meanwhile", async () => {
            const id = await createDraft()
            await damage(id)
            await begin(id)
            await addProduct(id)
            // As an edit was saved before: with the taxes the draft had.
            const [change] = await orders().listOrderChanges({
              order_id: id,
              status: "pending",
            })
            await orders().confirmOrderChange(change.id)
            await post(`draft-orders/${id}/convert-to-order`)
            await expectTaxes(id, {
              shipping: STANDARD,
              taxesIn,
              products: 2,
              entity: "orders",
            })
            await payable(id)
          })

          it("has them once after the next edit that is saved", async () => {
            const id = await createDraft()
            await damage(id)
            await begin(id)
            await addProduct(id)
            await confirm(id)
            await expectTaxes(id, { shipping: STANDARD, taxesIn, products: 2 })
            await payable(id, "draft-orders")
          })
        })
      })

      it("asks for a price when the way to ship has none in the draft's currency", async () => {
        await post(`shipping-options/${expressId}`, {
          prices: [{ currency_code: "eur", amount: 5 }],
        })
        const id = await withTaxesApart()
        await begin(id)
        const { response } = await changeShipping(id, {
          shipping_option_id: expressId,
        }).catch((error) => error)
        expect(response.status).toEqual(400)
        expect(response.data.message).toContain("custom_amount")
        await expectTaxes(id, { shipping: STANDARD, taxesIn: false })
      })

      it("says which way to ship doesn't exist", async () => {
        const id = await withTaxesApart()
        await begin(id)
        const { response } = await changeShipping(id, {
          shipping_option_id: "so_none",
        }).catch((error) => error)
        expect(response.status).toEqual(404)
      })
    })
  },
})
