import {
  completeCartWorkflow,
  processPaymentWorkflow,
} from "@medusajs/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules, ProductStatus, PromotionStatus } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import {
  HeldMoney,
  heldMoney,
} from "../../../src/utils/providers/payment-paid-first/provider"

jest.setTimeout(100000)

const PROVIDER = "pp_paid-first_paid-first"
const PRICE = 1500
const OFF = 100
const TOTAL = PRICE - OFF

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("Store Carts API: completing a cart whose payment the provider already took", () => {
      let container
      let storeHeaders
      let region
      let salesChannel
      let variantId: string
      let inventoryItemId: string
      let locationId: string

      const admin = async (path: string, body: object) =>
        (await api.post(`/admin/${path}`, body, adminHeaders)).data

      beforeEach(async () => {
        container = getContainer()
        heldMoney.clear()
        await createAdminUser(dbConnection, adminHeaders, container)
        storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })
        region = (
          await admin("regions", {
            name: "US",
            currency_code: "usd",
            countries: ["us"],
            payment_providers: [PROVIDER],
            automatic_taxes: false,
          })
        ).region
        salesChannel = (await admin("sales-channels", { name: "Web" }))
          .sales_channel
        locationId = (await admin("stock-locations", { name: "Depot" }))
          .stock_location.id
        await admin(`stock-locations/${locationId}/sales-channels`, {
          add: [salesChannel.id],
        })
        inventoryItemId = (
          await admin("inventory-items", {
            sku: "tee",
            requires_shipping: false,
          })
        ).inventory_item.id
        await admin(`inventory-items/${inventoryItemId}/location-levels`, {
          location_id: locationId,
          stocked_quantity: 100,
        })
        variantId = (
          await admin("products", {
            title: "Tee",
            status: ProductStatus.PUBLISHED,
            options: [{ title: "Size", values: ["S"] }],
            sales_channels: [{ id: salesChannel.id }],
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
      })

      afterEach(() => {
        jest.restoreAllMocks()
      })

      const stock = (stocked_quantity: number) =>
        admin(
          `inventory-items/${inventoryItemId}/location-levels/${locationId}`,
          { stocked_quantity }
        )

      const createCode = async (code: string, more: object = {}) =>
        (
          await admin("promotions", {
            code,
            type: "standard",
            status: PromotionStatus.ACTIVE,
            is_automatic: false,
            application_method: {
              target_type: "items",
              type: "fixed",
              allocation: "across",
              currency_code: "usd",
              value: OFF,
            },
            // Some carts take two codes: they add up only when both allow it.
            metadata: { combines_with: ["code"] },
            ...more,
          })
        ).promotion

      const usesOf = async (id: string) =>
        (await api.get(`/admin/promotions/${id}`, adminHeaders)).data.promotion
          .used

      /** Opens a payment session for the cart. */
      const openSession = async (cartId: string) => {
        const { payment_collection } = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: cartId },
            storeHeaders
          )
        ).data
        const sessions = (
          await api.post(
            `/store/payment-collections/${payment_collection.id}/payment-sessions`,
            { provider_id: PROVIDER },
            storeHeaders
          )
        ).data.payment_collection.payment_sessions
        expect(sessions).toHaveLength(1)
        return sessions[0].id as string
      }

      /** A cart with the codes, its session open; paid at the provider with `status`. */
      const checkout = async (
        codes: string[],
        status: HeldMoney["status"] = "captured"
      ) => {
        const { cart } = (
          await api.post(
            `/store/carts`,
            {
              currency_code: "usd",
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              email: "buyer@test.com",
              items: [{ variant_id: variantId, quantity: 1 }],
              promo_codes: codes,
            },
            storeHeaders
          )
        ).data
        expect(cart.total).toEqual(PRICE - OFF * codes.length)
        const sessionId = await openSession(cart.id)
        const held = heldMoney.get(sessionId)!
        expect(held.amount).toEqual(cart.total)
        held.status = status
        return { cartId: cart.id as string, sessionId, held }
      }

      const ordersOf = async () =>
        (
          await api.get(
            `/admin/orders?fields=id,total,payment_status,*promotions`,
            adminHeaders
          )
        ).data.orders

      const pressPay = (cartId: string) =>
        api.post(`/store/carts/${cartId}/complete`, {}, storeHeaders).then(
          ({ data }) => data,
          ({ response }) => response.data
        )

      type Checkout = Awaited<ReturnType<typeof checkout>>
      // What the subscriber of the webhook's event does, without its delay.
      const webhook = async ({ sessionId }: Checkout) => {
        const input = await container
          .resolve(Modules.PAYMENT)
          .getWebhookActionAndData({
            provider: "paid-first_paid-first",
            payload: {
              data: { session_id: sessionId },
              rawData: "",
              headers: {},
            },
          })
        await processPaymentWorkflow(container).run({ input })
      }

      const ways: [string, (c: Checkout) => Promise<unknown>][] = [
        ["Pagar", ({ cartId }) => pressPay(cartId)],
        [
          "the status poll",
          ({ cartId }) =>
            completeCartWorkflow(container).run({
              input: { id: cartId },
              throwOnError: false,
            }),
        ],
        ["the webhook", webhook],
      ]

      describe("with a code that stopped working since", () => {
        const dead: [string, object, (id: string) => Promise<unknown>][] = [
          [
            "ran out",
            { limit: 1 },
            async () => {
              const other = await checkout(["OFF"])
              expect((await pressPay(other.cartId)).type).toEqual("order")
            },
          ],
          [
            "was switched off",
            { limit: 5 },
            (id) =>
              admin(`promotions/${id}`, { status: PromotionStatus.INACTIVE }),
          ],
        ]

        it.each(
          ways.flatMap(([way, complete]) =>
            dead.map(
              ([what, limits, kill]) =>
                [way, what, complete, limits, kill] as const
            )
          )
        )(
          "%s places the order at the total paid when the code %s",
          async (_way, _what, complete, limits, kill) => {
            const promotion = await createCode("OFF", limits)
            const paid = await checkout(["OFF"])
            await kill(promotion.id)
            const [before, uses] = [
              await ordersOf(),
              await usesOf(promotion.id),
            ]

            await complete(paid)

            const orders = await ordersOf()
            expect(orders).toHaveLength(before.length + 1)
            expect(orders.map((o) => [o.total, o.payment_status])).toEqual(
              orders.map(() => [TOTAL, "captured"])
            )
            expect(paid.held).toEqual({
              amount: TOTAL,
              status: "captured",
              refunded: 0,
            })
            expect(await usesOf(promotion.id)).toEqual(uses + 1)
          }
        )

        it("places the order when the code's campaign ended or its budget ran out", async () => {
          const campaign = async (name: string, budget: object) =>
            (
              await admin("campaigns", {
                name,
                campaign_identifier: name,
                budget: { currency_code: "usd", ...budget },
              })
            ).campaign
          const ended = await campaign("ended", { type: "spend", limit: 5000 })
          const spent = await campaign("spent", { type: "spend", limit: 150 })
          await createCode("ENDED", { campaign_id: ended.id })
          await createCode("SPENT", { campaign_id: spent.id })
          const paid = await checkout(["ENDED", "SPENT"])
          const other = await checkout(["SPENT"])
          expect((await pressPay(other.cartId)).type).toEqual("order")
          await admin(`campaigns/${ended.id}`, { ends_at: new Date(0) })

          const { type, order } = await pressPay(paid.cartId)

          expect(type).toEqual("order")
          expect(order.total).toEqual(PRICE - 2 * OFF)
          expect(paid.held.refunded).toEqual(0)
          const used = async (id: string) =>
            (
              await api.get(
                `/admin/campaigns/${id}?fields=budget.*`,
                adminHeaders
              )
            ).data.campaign.budget.used
          expect([await used(ended.id), await used(spent.id)]).toEqual([
            100, 200,
          ])
        })

        it.each([
          ["open"],
          ["expired"],
          ["requires_action"],
          ["pending"],
          ["declined"],
          ["canceled"],
        ] as const)(
          "refuses, as today, a cart whose payment is %s",
          async (status) => {
            const promotion = await createCode("OFF", { limit: 5 })
            const { cartId } = await checkout(["OFF"], status)
            await admin(`promotions/${promotion.id}`, {
              status: PromotionStatus.INACTIVE,
            })

            expect(await pressPay(cartId)).toEqual(
              expect.objectContaining({
                type: "not_allowed",
                message: "Promotion OFF is not active.",
              })
            )
            expect(await ordersOf()).toEqual([])
            expect(await usesOf(promotion.id)).toEqual(0)
          }
        )

        it("refuses, as today, when the provider doesn't answer, and places the order once it does", async () => {
          const promotion = await createCode("OFF", { limit: 5 })
          const { cartId, held } = await checkout(["OFF"])
          await admin(`promotions/${promotion.id}`, {
            status: PromotionStatus.INACTIVE,
          })
          held.unreachable = true
          expect((await pressPay(cartId)).message).toEqual(
            "Promotion OFF is not active."
          )

          held.unreachable = false
          expect((await pressPay(cartId)).type).toEqual("order")
          expect(held.refunded).toEqual(0)
        })

        it("asks the provider whether the cart is paid", async () => {
          const promotion = await createCode("OFF", { limit: 5 })
          const { cartId, sessionId } = await checkout(["OFF"], "open")
          await admin(`promotions/${promotion.id}`, {
            status: PromotionStatus.INACTIVE,
          })
          await container.resolve(Modules.PAYMENT).updatePaymentSession({
            id: sessionId,
            amount: TOTAL,
            currency_code: "usd",
            data: { session_id: sessionId, status: "captured", paid: true },
          })

          expect((await pressPay(cartId)).message).toEqual(
            "Promotion OFF is not active."
          )
        })

        it("records a use past the limits only when they are what refused it", async () => {
          const promotion = await createCode("OFF", { limit: 5 })
          const paid = await checkout(["OFF"])
          jest
            .spyOn(container.resolve(Modules.PROMOTION), "registerUsage")
            .mockRejectedValueOnce(new Error("no answer from the database"))

          await pressPay(paid.cartId)

          expect(await ordersOf()).toEqual([])
          expect(await usesOf(promotion.id)).toEqual(0)
          expect(paid.held.refunded).toEqual(0)

          expect((await pressPay(paid.cartId)).type).toEqual("order")
          expect(await usesOf(promotion.id)).toEqual(1)
          expect(paid.held.refunded).toEqual(0)
        })

        it("two carts take the last use at once: the paid one always gets its order", async () => {
          const promotion = await createCode("OFF", { limit: 1 })
          const paid = await checkout(["OFF"])
          const unpaid = await checkout(["OFF"], "open")

          const [mine] = await Promise.all([
            pressPay(paid.cartId),
            pressPay(unpaid.cartId),
          ])

          expect(mine.type).toEqual("order")
          expect(paid.held.refunded).toEqual(0)
          expect(await ordersOf()).toHaveLength(1)
          // The unpaid one never keeps a use: it has no order.
          expect(await usesOf(promotion.id)).toEqual(1)
        })

        it("Pagar and the webhook at once place one order and refund nothing", async () => {
          const promotion = await createCode("OFF", { limit: 5 })
          const paid = await checkout(["OFF"])
          await admin(`promotions/${promotion.id}`, {
            status: PromotionStatus.INACTIVE,
          })

          await Promise.all([pressPay(paid.cartId), webhook(paid)])

          expect(await ordersOf()).toHaveLength(1)
          expect(paid.held.refunded).toEqual(0)
          expect(await usesOf(promotion.id)).toEqual(1)
        })
      })

      // A link outlives the promotion it is to: the cart reads its promotion back as an empty entry.
      describe("with a code that was deleted since", () => {
        const withDeleted = async (
          beside: string[] = [],
          status?: HeldMoney["status"]
        ) => {
          const promotion = await createCode("OFF", { limit: 5 })
          const paid = await checkout(["OFF", ...beside], status)
          await api.delete(`/admin/promotions/${promotion.id}`, adminHeaders)
          return paid
        }

        it.each(ways)(
          "%s places the order at the total paid, and gives nothing back",
          async (_way, complete) => {
            const paid = await withDeleted()

            await complete(paid)

            const orders = await ordersOf()
            expect(orders.map((o) => [o.total, o.payment_status])).toEqual([
              [TOTAL, "captured"],
            ])
            expect(orders[0].promotions).toEqual([])
            expect(paid.held).toEqual({
              amount: TOTAL,
              status: "captured",
              refunded: 0,
            })
          }
        )

        it("places it linked to the code beside it that is still there", async () => {
          const kept = await createCode("KEPT", { limit: 5 })
          const paid = await withDeleted(["KEPT"])

          await webhook(paid)

          const orders = await ordersOf()
          expect(orders.map((o) => o.total)).toEqual([PRICE - 2 * OFF])
          expect(orders[0].promotions.map((p) => p.id)).toEqual([kept.id])
          expect(await usesOf(kept.id)).toEqual(1)
          expect(paid.held.refunded).toEqual(0)
        })

        it("Pagar and the webhook at once place one order and refund nothing", async () => {
          const paid = await withDeleted()

          await Promise.all([pressPay(paid.cartId), webhook(paid)])

          expect(await ordersOf()).toHaveLength(1)
          expect(paid.held.refunded).toEqual(0)
        })

        it("refuses, by the code's name, a cart that isn't paid", async () => {
          const { cartId } = await withDeleted([], "open")

          expect(await pressPay(cartId)).toEqual(
            expect.objectContaining({
              type: "not_allowed",
              message: "Promotion OFF is not active.",
            })
          )
          expect(await ordersOf()).toEqual([])
        })
      })

      describe("when the order fails", () => {
        it.each(ways.slice(0, 2))(
          "%s, before the payment is recorded: the money and the use stay as they were, and the next try places the order",
          async (_way, complete) => {
            const promotion = await createCode("OFF", { limit: 5 })
            const paid = await checkout(["OFF"])
            await admin(`promotions/${promotion.id}`, {
              status: PromotionStatus.INACTIVE,
            })
            await stock(0)
            await complete(paid)
            expect(await ordersOf()).toEqual([])
            expect(paid.held).toEqual({
              amount: TOTAL,
              status: "captured",
              refunded: 0,
            })
            expect(await usesOf(promotion.id)).toEqual(0)

            await stock(5)
            await complete(paid)
            expect(await ordersOf()).toHaveLength(1)
            expect(paid.held.refunded).toEqual(0)
            expect(await usesOf(promotion.id)).toEqual(1)
          }
        )

        it("the webhook, which records the payment first: it is refunded once, and the shopper can pay again", async () => {
          const promotion = await createCode("OFF", { limit: 5 })
          const paid = await checkout(["OFF"])
          await stock(0)
          await webhook(paid)
          expect(await ordersOf()).toEqual([])
          expect(paid.held.refunded).toEqual(TOTAL)
          expect(await usesOf(promotion.id)).toEqual(0)

          await stock(5)
          await webhook(paid).catch(() => undefined)
          expect(await ordersOf()).toEqual([])
          expect(paid.held.refunded).toEqual(TOTAL)

          const next = heldMoney.get(await openSession(paid.cartId))!
          next.status = "captured"
          expect((await pressPay(paid.cartId)).type).toEqual("order")
          expect(next.refunded).toEqual(0)
          expect(await usesOf(promotion.id)).toEqual(1)
        })

        it("the webhook, with a code that was switched off too: it is refunded once and the use given back", async () => {
          const promotion = await createCode("OFF", { limit: 5 })
          const paid = await checkout(["OFF"])
          await admin(`promotions/${promotion.id}`, {
            status: PromotionStatus.INACTIVE,
          })
          await stock(0)
          await webhook(paid)
          expect(await ordersOf()).toEqual([])
          expect(paid.held.refunded).toEqual(TOTAL)
          expect(await usesOf(promotion.id)).toEqual(0)
        })

        it.each(ways)(
          "%s, after the payment is recorded: it is refunded once and the use given back",
          async (_way, complete) => {
            const promotion = await createCode("OFF", { limit: 5 })
            const paid = await checkout(["OFF"])
            await admin(`promotions/${promotion.id}`, {
              status: PromotionStatus.INACTIVE,
            })
            jest
              .spyOn(container.resolve(Modules.ORDER), "addOrderTransactions")
              .mockRejectedValueOnce(new Error("no order today"))

            await complete(paid)

            expect(await ordersOf()).toEqual([])
            expect(paid.held.refunded).toEqual(TOTAL)
            expect(await usesOf(promotion.id)).toEqual(0)

            // The money went back: nothing places an order with it.
            await complete(paid)
            expect(await ordersOf()).toEqual([])
            expect(paid.held.refunded).toEqual(TOTAL)
          }
        )

        it("an authorized payment is canceled, never places an order after that, and the shopper can pay again", async () => {
          const paid = await checkout([], "authorized")
          // Nothing was captured, so the order has no transaction to add: the
          // next step after the payment is the lock's release.
          jest
            .spyOn(container.resolve(Modules.LOCKING), "release")
            .mockRejectedValueOnce(new Error("no order today"))
          await pressPay(paid.cartId)
          expect(paid.held.status).toEqual("canceled")

          const again = await pressPay(paid.cartId)

          expect(again).toEqual(
            expect.objectContaining({
              type: "cart",
              error: expect.objectContaining({
                type: "payment_authorization_error",
              }),
            })
          )
          expect(await ordersOf()).toEqual([])

          const next = heldMoney.get(await openSession(paid.cartId))!
          next.status = "captured"
          expect((await pressPay(paid.cartId)).type).toEqual("order")
          expect(next.refunded).toEqual(0)
        })

        it("a recorded payment given back at the provider places no order, and the shopper can pay again", async () => {
          const paid = await checkout([])
          await container
            .resolve(Modules.PAYMENT)
            .authorizePaymentSession(paid.sessionId, {})
          paid.held.refunded = PRICE // a person refunded it at the provider

          expect((await pressPay(paid.cartId)).type).toEqual("cart")
          expect(await ordersOf()).toEqual([])
          expect(paid.held.refunded).toEqual(PRICE)

          const next = heldMoney.get(await openSession(paid.cartId))!
          next.status = "captured"
          expect((await pressPay(paid.cartId)).type).toEqual("order")
          expect(
            (await ordersOf()).map((o) => [o.total, o.payment_status])
          ).toEqual([[PRICE, "captured"]])
        })

        it("a recorded payment refunded in part at the provider places no order, and is neither refunded nor charged again", async () => {
          const paid = await checkout([])
          await container
            .resolve(Modules.PAYMENT)
            .authorizePaymentSession(paid.sessionId, {})
          paid.held.refunded = 400

          expect((await pressPay(paid.cartId)).type).toEqual("cart")
          expect(await ordersOf()).toEqual([])
          expect(paid.held.refunded).toEqual(400)
          await expect(openSession(paid.cartId)).rejects.toThrow("400")
        })

        it("completing again after the order was refunded still answers with the order", async () => {
          const paid = await checkout([])
          const { order } = await pressPay(paid.cartId)
          paid.held.refunded = PRICE

          expect(await pressPay(paid.cartId)).toEqual(
            expect.objectContaining({
              type: "order",
              order: expect.objectContaining({ id: order.id }),
            })
          )
        })
      })
    })
  },
})
