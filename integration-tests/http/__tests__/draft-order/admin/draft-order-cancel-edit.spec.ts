import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, PromotionStatus } from "@medusajs/utils"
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
/** On everything but express, which pays more. */
const TAX = 0.1
const EXPRESS_TAX = 0.5

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Admin Draft Orders API: an edit that is canceled, or saved", () => {
      let regionId: string
      let salesChannelId: string
      let variantId: string
      let standardId: string
      let expressId: string
      /** By code. */
      let promotions: Record<string, string>

      const post = async (path: string, body: object = {}) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data
      const remove = async (path: string, data?: object) =>
        (await api.delete(`/admin/${path}`, { ...adminHeaders, data })).data

      const createCode = async (
        code: string,
        application_method: object,
        rest: object = {}
      ) => {
        const { promotion } = await post("promotions", {
          code,
          type: "standard",
          status: PromotionStatus.ACTIVE,
          application_method: {
            target_type: "items",
            type: "percentage",
            allocation: "across",
            ...application_method,
          },
          ...rest,
        })
        promotions[code] = promotion.id
      }

      beforeAll(async () => {
        await createAdminUser(dbConnection, adminHeaders, getContainer())
        ;({ regionId, salesChannelId, standardId, expressId, variantId } =
          await createDraftOrderStore({
            api,
            price: PRICE,
            shipping: { standard: SHIPPING, express: EXPRESS },
            automatic_taxes: true,
          }))
        const { tax_region } = await post("tax-regions", {
          country_code: "us",
          provider_id: "tp_system",
          default_tax_rate: { name: "Sales", code: "sales", rate: TAX * 100 },
        })
        await post("tax-rates", {
          tax_region_id: tax_region.id,
          name: "Express",
          code: "express",
          rate: EXPRESS_TAX * 100,
          rules: [{ reference: "shipping_option", reference_id: expressId }],
        })

        promotions = {}
        await createCode("TWENTY", { value: 20 })
        await createCode("HALF", { value: 50 })
        // These two add up.
        const both = { metadata: { combines_with: ["code", "shipping"] } }
        await createCode("TEN", { value: 10 }, both)
        await createCode("THIRTY", { value: 30 }, both)
        // An offer: two or more units at 40% off.
        await createCode(
          "PACK",
          {
            value: 40,
            allocation: "each",
            max_quantity: 1000,
          },
          { type: "offer" }
        )

        await dbUtils.snapshot()
      })

      const createDraft = async (promo_codes: string[] = []) => {
        const { draft_order } = await post("draft-orders", {
          email: "buyer@test.com",
          region_id: regionId,
          sales_channel_id: salesChannelId,
          shipping_address: { country_code: "us", address_1: "Main 1" },
          items: [{ variant_id: variantId, quantity: 2 }],
          shipping_methods: [
            {
              shipping_option_id: standardId,
              // Its own, and not the option's.
              name: "To the north branch",
              data: { branch: "north" },
              amount: SHIPPING,
            },
          ],
          promo_codes,
        })
        return draft_order.id as string
      }

      /** What the buyer pays, and all that decides it now or in the next edit. */
      const read = async (id: string) => {
        const { draft_order } = (
          await api.get(
            `/admin/draft-orders/${id}?fields=id,total,discount_total,tax_total,*items,*items.adjustments,*shipping_methods,*shipping_methods.adjustments,*shipping_methods.tax_lines`,
            adminHeaders
          )
        ).data
        // The links themselves: read with the draft, one to a deleted promotion is an empty entry.
        const links = await getContainer().resolve(
          ContainerRegistrationKeys.REMOTE_QUERY
        )({
          entryPoint: "order_promotion",
          fields: ["promotion_id"],
          variables: { order_id: [id] },
        })
        const discounts = ({ adjustments = [] }: any) =>
          adjustments.map(({ code, amount }) => `${code} ${amount}`).sort()

        return {
          total: draft_order.total,
          discount_total: draft_order.discount_total,
          tax_total: draft_order.tax_total,
          items: draft_order.items.map((item) => ({
            quantity: item.quantity,
            discounts: discounts(item),
          })),
          shipping: draft_order.shipping_methods.map((method) => ({
            id: method.id,
            option: method.shipping_option_id,
            name: method.name,
            data: method.data,
            amount: method.amount,
            taxes: method.tax_lines.map(({ code, rate }) => `${code} ${rate}`),
            discounts: discounts(method),
          })),
          codes: links
            .map((link) =>
              Object.keys(promotions).find(
                (code) => promotions[code] === link.promotion_id
              )
            )
            .sort(),
        }
      }

      const begin = (id: string) => post(`draft-orders/${id}/edit`)
      const cancel = (id: string) => remove(`draft-orders/${id}/edit`)
      const confirm = async (id: string) => {
        await post(`draft-orders/${id}/edit/request`)
        await post(`draft-orders/${id}/edit/confirm`)
      }

      const add = (id: string, ...promo_codes: string[]) =>
        post(`draft-orders/${id}/edit/promotions`, { promo_codes })
      const takeOff = (id: string, ...promo_codes: string[]) =>
        remove(`draft-orders/${id}/edit/promotions`, { promo_codes })
      const addProduct = (id: string) =>
        post(`draft-orders/${id}/edit/items`, {
          items: [{ variant_id: variantId, quantity: 1 }],
        })
      const addExpress = async (id: string) => {
        const { draft_order_preview } = await post(
          `draft-orders/${id}/edit/shipping-methods`,
          { shipping_option_id: expressId }
        )
        const method = draft_order_preview.shipping_methods.find((one) =>
          one.actions?.some(({ action }) => action === "SHIPPING_ADD")
        )
        return {
          id: method.id as string,
          actionId: method.actions.find(
            ({ action }) => action === "SHIPPING_ADD"
          ).id as string,
        }
      }
      const changeShipping = async (
        id: string,
        custom_amount: number,
        shipping_option_id = standardId,
        methodId?: string
      ) =>
        post(
          `draft-orders/${id}/edit/shipping-methods/method/${
            methodId ?? (await read(id)).shipping[0].id
          }`,
          { shipping_option_id, custom_amount }
        )
      const deletePromotion = (code: string) =>
        remove(`promotions/${promotions[code]}`)

      type Case = [
        what: string,
        codes: string[],
        change: (id: string) => Promise<unknown>
      ]

      const codeCases: Case[] = [
        ["a code added", ["TWENTY"], (id) => add(id, "HALF")],
        ["its code taken off", ["TWENTY"], (id) => takeOff(id, "TWENTY")],
        [
          "a code added and taken off",
          [],
          async (id) => {
            await add(id, "TWENTY")
            await takeOff(id, "TWENTY")
          },
        ],
        [
          "a code added and taken off, beside its own",
          ["TEN"],
          async (id) => {
            await add(id, "THIRTY")
            await takeOff(id, "THIRTY")
          },
        ],
        [
          "its code taken off and added again",
          ["TWENTY"],
          async (id) => {
            await takeOff(id, "TWENTY")
            await add(id, "TWENTY")
          },
        ],
        [
          "its code taken off, added and taken off again",
          ["TWENTY"],
          async (id) => {
            await takeOff(id, "TWENTY")
            await add(id, "TWENTY")
            await takeOff(id, "TWENTY")
          },
        ],
        ["the code it has added again", ["TWENTY"], (id) => add(id, "TWENTY")],
        [
          "the code it has added again with another",
          ["TEN"],
          (id) => add(id, "TEN", "THIRTY"),
        ],
        ["a code it doesn't have taken off", [], (id) => takeOff(id, "TWENTY")],
        [
          "one of two codes that combine taken off",
          ["TEN", "THIRTY"],
          async (id) => {
            await takeOff(id, "TEN")
            await addProduct(id)
          },
        ],
        ["its offer taken off", ["PACK"], (id) => takeOff(id, "PACK")],
        [
          "its code taken off, and then deleted",
          ["TWENTY"],
          async (id) => {
            await takeOff(id, "TWENTY")
            await deletePromotion("TWENTY")
          },
        ],
        [
          "a code added, and then deleted",
          [],
          async (id) => {
            await add(id, "TWENTY")
            await deletePromotion("TWENTY")
          },
        ],
      ]

      const shippingCases: Case[] = [
        ["its shipping changed", [], (id) => changeShipping(id, 99)],
        [
          "its shipping changed twice",
          [],
          async (id) => {
            await changeShipping(id, 99)
            await changeShipping(id, 42)
          },
        ],
        [
          "its shipping changed three times",
          [],
          async (id) => {
            await changeShipping(id, 99)
            await changeShipping(id, 42)
            await changeShipping(id, 7)
          },
        ],
        [
          "another way to ship, taxed otherwise",
          [],
          (id) => changeShipping(id, 99, expressId),
        ],
        [
          "another way to ship and back, at another price",
          [],
          async (id) => {
            await changeShipping(id, 99, expressId)
            await changeShipping(id, 42)
          },
        ],
        [
          "a way to ship just added changed",
          [],
          async (id) => {
            const { id: methodId } = await addExpress(id)
            await changeShipping(id, 99, expressId, methodId)
          },
        ],
        [
          "a way to ship just added changed and taken off",
          [],
          async (id) => {
            const { id: methodId, actionId } = await addExpress(id)
            await changeShipping(id, 99, expressId, methodId)
            await remove(`draft-orders/${id}/edit/shipping-methods/${actionId}`)
          },
        ],
        [
          "its shipping changed twice and taken off",
          [],
          async (id) => {
            await changeShipping(id, 99)
            await changeShipping(id, 42)
            await remove(
              `draft-orders/${id}/edit/shipping-methods/method/${
                (
                  await read(id)
                ).shipping[0].id
              }`
            )
          },
        ],
      ]

      const bothCases: Case[] = [
        [
          "codes, shipping and products changed",
          ["TEN"],
          async (id) => {
            await changeShipping(id, 99)
            await add(id, "THIRTY")
            await addProduct(id)
            await changeShipping(id, 42, expressId)
            await takeOff(id, "TEN")
            await addExpress(id)
            await takeOff(id, "THIRTY")
            await add(id, "HALF")
          },
        ],
      ]

      describe("canceled: the draft is as it was, and so is its next edit", () => {
        it.each([...codeCases, ...shippingCases, ...bothCases])(
          "%s",
          async (_, codes, change) => {
            const id = await createDraft(codes)
            // The same draft, never edited before.
            const twin = await createDraft(codes)
            const before = await read(id)

            await begin(id)
            await change(id)
            await cancel(id)

            expect(await read(id)).toEqual(before)

            const totals = async (one: string) => {
              await begin(one)
              await addProduct(one)
              await confirm(one)
              const { total, discount_total, tax_total } = await read(one)
              return { total, discount_total, tax_total }
            }
            expect(await totals(id)).toEqual(await totals(twin))
          }
        )

        it("to a way to ship with no tax, from one that has", async () => {
          const { tax_regions } = (
            await api.get(
              "/admin/tax-regions?fields=id,*tax_rates",
              adminHeaders
            )
          ).data
          const sales = tax_regions[0].tax_rates.find((one) => one.is_default)
          await remove(`tax-rates/${sales.id}`)
          const id = await createDraft()
          const before = await read(id)
          expect(before.total).toEqual(ITEMS + SHIPPING)

          await begin(id)
          await changeShipping(id, 99, expressId)
          await cancel(id)
          expect(await read(id)).toEqual(before)

          // And back to it in an edit that is saved.
          await begin(id)
          await changeShipping(id, 99, expressId)
          await changeShipping(id, 42)
          await confirm(id)
          expect((await read(id)).total).toEqual(ITEMS + 42)
        })

        it("twice: the second goes back to the same draft", async () => {
          const id = await createDraft(["TWENTY"])
          const before = await read(id)

          for (const amount of [99, 42]) {
            await begin(id)
            await changeShipping(id, amount)
            await changeShipping(id, amount + 1)
            await takeOff(id, "TWENTY")
            await add(id, "TWENTY")
            await cancel(id)
            expect(await read(id)).toEqual(before)
          }
        })

        it("after one that was saved: goes back to what was saved", async () => {
          const id = await createDraft(["TWENTY"])
          await begin(id)
          await changeShipping(id, 99)
          await changeShipping(id, 42)
          await takeOff(id, "TWENTY")
          await add(id, "HALF")
          await confirm(id)
          const saved = await read(id)

          await begin(id)
          await changeShipping(id, 7)
          await changeShipping(id, 8)
          await add(id, "TWENTY")
          await takeOff(id, "TWENTY", "HALF")
          await cancel(id)

          expect(await read(id)).toEqual(saved)
        })
      })

      describe("saved: the draft has what the edit left", () => {
        /** [what, codes, change, discount in %, shipping with its tax, codes after] */
        const saved: [...Case, number, number, string[]][] = [
          [
            "a code added and taken off",
            [],
            codeCases[2][2],
            0,
            SHIPPING * (1 + TAX),
            [],
          ],
          [
            "its code taken off and added again",
            ["TWENTY"],
            codeCases[4][2],
            20,
            SHIPPING * (1 + TAX),
            ["TWENTY"],
          ],
          [
            "the code it has added again",
            ["TWENTY"],
            (id) => add(id, "TWENTY"),
            20,
            SHIPPING * (1 + TAX),
            ["TWENTY"],
          ],
          [
            "a code it doesn't have taken off",
            ["TWENTY"],
            (id) => takeOff(id, "HALF"),
            20,
            SHIPPING * (1 + TAX),
            ["TWENTY"],
          ],
          [
            "a code beside its own, which combine",
            ["TEN"],
            (id) => add(id, "TEN", "THIRTY"),
            // 30% off, and 10% off what is left.
            37,
            SHIPPING * (1 + TAX),
            ["TEN", "THIRTY"],
          ],
          [
            "its offer taken off",
            ["PACK"],
            (id) => takeOff(id, "PACK"),
            0,
            SHIPPING * (1 + TAX),
            [],
          ],
          [
            "its shipping changed twice",
            [],
            shippingCases[1][2],
            0,
            42 * (1 + TAX),
            [],
          ],
          [
            "codes and shipping, another way to ship",
            ["TWENTY"],
            async (id) => {
              await changeShipping(id, 99)
              await add(id, "HALF")
              await changeShipping(id, 42, expressId)
              await takeOff(id, "TWENTY")
            },
            50,
            42 * (1 + EXPRESS_TAX),
            ["HALF"],
          ],
        ]

        it.each(saved)(
          "%s",
          async (_, codes, change, percentage, shipping, left) => {
            const id = await createDraft(codes)

            await begin(id)
            await change(id)
            await confirm(id)

            const after = await read(id)
            expect(after.codes).toEqual(left)
            expect(after.total).toBeCloseTo(
              ITEMS * (1 - percentage / 100) * (1 + TAX) + shipping,
              5
            )
          }
        )
      })
    })
  },
})
