import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createDraftOrderStore } from "../../fixtures/draft-order"

jest.setTimeout(300000)

const SHIPPING = 5
const EXPRESS = 10
/** What a draft's way to ship has of its own, and its option doesn't. */
const OWN = { name: "To the north branch", data: { branch: "north" } }

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Admin Draft Orders API: the name of a way to ship that is changed", () => {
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
            price: 1500,
            shipping: { standard: SHIPPING, express: EXPRESS },
          }))
        await dbUtils.snapshot()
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
      const createDraft = () =>
        create([{ shipping_option_id: standardId, amount: SHIPPING, ...OWN }])

      const begin = (id: string) => post(`draft-orders/${id}/edit`)
      const cancel = (id: string) => remove(`draft-orders/${id}/edit`)
      const confirm = async (id: string) => {
        await post(`draft-orders/${id}/edit/request`)
        await post(`draft-orders/${id}/edit/confirm`)
      }

      const methodOf = async (id: string, entity = "draft-orders") => {
        const data = (
          await api.get(
            `/admin/${entity}/${id}?fields=id,*shipping_methods`,
            adminHeaders
          )
        ).data
        const { shipping_methods } = data.draft_order ?? data.order
        expect(shipping_methods).toHaveLength(1)
        return shipping_methods[0]
      }
      const read = async (id: string, entity?: string) => {
        const method = await methodOf(id, entity)
        return {
          option: method.shipping_option_id,
          amount: method.amount,
          name: method.name,
          data: method.data,
        }
      }
      const change = async (id: string, body: object) => {
        const { id: methodId } = await methodOf(id)
        const { draft_order_preview } = await post(
          `draft-orders/${id}/edit/shipping-methods/method/${methodId}`,
          body
        )
        return draft_order_preview.shipping_methods[0]
      }

      /** The way to ship of a draft it was added to, and never changed. */
      const added = async (
        shipping_option_id: string,
        custom_amount?: number
      ) => {
        const id = await create([])
        await begin(id)
        await post(`draft-orders/${id}/edit/shipping-methods`, {
          shipping_option_id,
          custom_amount,
        })
        await confirm(id)
        return await read(id)
      }

      it.each([
        ["at the option's price", undefined, EXPRESS],
        ["at a price of its own", 99, 99],
      ])(
        "another way to ship, %s: the draft and its order have its name",
        async (_, custom_amount, amount) => {
          const id = await createDraft()
          await begin(id)
          const preview = await change(id, {
            shipping_option_id: expressId,
            custom_amount,
          })
          expect(preview.name).toEqual("express")
          await confirm(id)

          const after = await read(id)
          expect(after).toMatchObject({
            option: expressId,
            name: "express",
            amount,
          })
          // As one that was added, with nothing of the way to ship before it.
          expect(after).toEqual({
            ...(await added(expressId, custom_amount)),
            data: null,
          })

          await post(`draft-orders/${id}/convert-to-order`)
          expect(await read(id, "orders")).toEqual(after)
        }
      )

      it("one just added has the name of the one it is changed to", async () => {
        const id = await create([])
        await begin(id)
        const { draft_order_preview } = await post(
          `draft-orders/${id}/edit/shipping-methods`,
          { shipping_option_id: standardId }
        )
        await post(
          `draft-orders/${id}/edit/shipping-methods/method/${draft_order_preview.shipping_methods[0].id}`,
          { shipping_option_id: expressId, custom_amount: 99 }
        )
        await confirm(id)
        expect(await read(id)).toMatchObject({
          option: expressId,
          name: "express",
        })
      })

      it.each([
        ["only its price", () => ({ custom_amount: 99 }), 99],
        [
          "the same way to ship at another price",
          () => ({ shipping_option_id: standardId, custom_amount: 99 }),
          99,
        ],
        [
          "the same way to ship",
          () => ({ shipping_option_id: standardId }),
          SHIPPING,
        ],
        [
          "only the note",
          () => ({ internal_note: "Rings the bell" }),
          SHIPPING,
        ],
      ])("%s: keeps the name it had", async (_, body, amount) => {
        const id = await createDraft()
        await begin(id)
        await change(id, body())
        await confirm(id)
        expect(await read(id)).toEqual({ option: standardId, amount, ...OWN })
      })

      it("keeps its name at another price when its option was deleted", async () => {
        const id = await createDraft()
        await remove(`shipping-options/${standardId}`)
        await begin(id)
        await change(id, { shipping_option_id: standardId, custom_amount: 99 })
        await confirm(id)
        expect(await read(id)).toEqual({
          option: standardId,
          amount: 99,
          ...OWN,
        })
      })

      it("a way to ship that doesn't exist is refused, also at a price of its own", async () => {
        const id = await createDraft()
        const before = await read(id)
        await begin(id)
        const { response } = await change(id, {
          shipping_option_id: "so_none",
          custom_amount: 99,
        }).catch((error) => error)
        expect(response?.status).toEqual(404)
        expect(await read(id)).toEqual(before)
      })

      it("has the name of the last one after two edits, and goes back to what was saved", async () => {
        const id = await createDraft()
        await begin(id)
        await change(id, { shipping_option_id: expressId })
        await confirm(id)
        const saved = await read(id)
        expect(saved.name).toEqual("express")

        await begin(id)
        await change(id, { custom_amount: 99 })
        await change(id, { shipping_option_id: standardId })
        await change(id, { custom_amount: 42 })
        await cancel(id)
        expect(await read(id)).toEqual(saved)

        await begin(id)
        await change(id, { custom_amount: 99 })
        await change(id, { shipping_option_id: standardId })
        await confirm(id)
        expect(await read(id)).toEqual({
          ...(await added(standardId)),
          data: null,
        })
      })

      it("has its own name again when the edit goes back to the way to ship it had", async () => {
        const id = await createDraft()
        await begin(id)
        await change(id, { custom_amount: 42 })
        await change(id, { shipping_option_id: expressId })
        // Its option isn't needed for that.
        await remove(`shipping-options/${standardId}`)
        await change(id, { shipping_option_id: standardId, custom_amount: 99 })
        await confirm(id)
        expect(await read(id)).toEqual({
          option: standardId,
          amount: 99,
          ...OWN,
        })
      })

      it("has the name it had when a change fails halfway", async () => {
        const id = await createDraft()
        const before = await read(id)
        await begin(id)
        const fails = jest
          .spyOn(orders(), "addOrderAction")
          .mockRejectedValueOnce(new Error("The action wasn't saved"))
        const { response } = await change(id, {
          shipping_option_id: expressId,
          custom_amount: 99,
        }).catch((error) => error)
        expect(fails).toHaveBeenCalledTimes(1)
        fails.mockRestore()
        expect(response.status).toEqual(500)
        expect(await read(id)).toEqual(before)
      })

      describe("in an edit begun when names weren't kept", () => {
        /** Its change as it was saved then: it renamed nothing, and said nothing of names. */
        const beginBefore = async () => {
          const id = await createDraft()
          const before = await read(id)
          await begin(id)
          await change(id, { shipping_option_id: expressId, custom_amount: 99 })

          const [{ actions }] = await orders().listOrderChanges(
            { order_id: id, status: "pending" },
            { relations: ["actions"] }
          )
          const [{ id: actionId, details }] = actions
          await orders().updateOrderChangeActions([
            {
              id: actionId,
              details: Object.fromEntries(
                Object.entries(details!).filter(
                  ([key]) => !/_(name|data)$/.test(key)
                )
              ),
            },
          ])
          await orders().updateOrderShippingMethods([
            { id: (await methodOf(id)).id, ...OWN },
          ])
          return { id, before }
        }

        it("it can be canceled", async () => {
          const { id, before } = await beginBefore()
          await cancel(id)
          expect(await read(id)).toEqual(before)
        })

        it("it can be saved", async () => {
          const { id } = await beginBefore()
          await confirm(id)
          expect(await read(id)).toEqual({
            option: expressId,
            amount: 99,
            ...OWN,
          })
        })

        it("it can be canceled after a change that keeps them", async () => {
          const { id, before } = await beginBefore()
          // Back to the way to ship it had: it still has its name.
          await change(id, { shipping_option_id: standardId })
          expect(await read(id)).toEqual(before)
          await change(id, { shipping_option_id: expressId })
          expect((await read(id)).name).toEqual("express")
          await cancel(id)
          expect(await read(id)).toEqual(before)
        })
      })
    })
  },
})
