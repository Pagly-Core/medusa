import { processPaymentWorkflow } from "@medusajs/core-flows"
import {
  Modules,
  PaymentActions,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  medusaIntegrationTestRunner,
  TestEventUtils,
} from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(120 * 1000)

// Authorizes every order with no money moved: a bank transfer or cash.
const MANUAL = "pp_system_default"
// Any other provider's authorization holds the money, as a card's does.
const CARD = "pp_system_default_2"
// Places the order with no payment yet.
const PENDING = "pp_pending-auth_pending-auth"

// Pagly: an order issues one gift card per gift card unit bought, once it is
// paid in full and however the payment comes, even when its events are
// delivered twice. Every new card announces itself with `gift_card.created`
// (what the gift card email listens to).
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, api, getContainer, dbUtils }) => {
    let storeHeaders
    let region
    let salesChannel
    let giftCardProduct

    beforeAll(async () => {
      await createAdminUser(dbConnection, adminHeaders, getContainer())
      const publishableKey = await generatePublishableKey(getContainer())
      storeHeaders = generateStoreHeaders({ publishableKey })

      giftCardProduct = (
        await api.post(
          `/admin/products`,
          {
            title: "Gift card",
            status: ProductStatus.PUBLISHED,
            is_giftcard: true,
            options: [{ title: "Amount", values: ["1000"] }],
            variants: [
              {
                title: "1000",
                manage_inventory: false,
                options: { Amount: "1000" },
                prices: [{ amount: 1000, currency_code: "usd" }],
              },
            ],
          },
          adminHeaders
        )
      ).data.product

      salesChannel = (
        await api.post(
          `/admin/sales-channels`,
          { name: "issuing-channel" },
          adminHeaders
        )
      ).data.sales_channel

      region = (
        await api.post(
          "/admin/regions",
          {
            payment_providers: [MANUAL, CARD, PENDING],
            name: "issuing-region",
            currency_code: "usd",
          },
          adminHeaders
        )
      ).data.region

      await dbUtils.snapshot()
    })

    const eventBus = () => getContainer().resolve(Modules.EVENT_BUS)

    const byId = (a: { id: string }, b: { id: string }) =>
      a.id.localeCompare(b.id)

    /** Collects the events published under a name, as the event bus emits them. */
    const collect = (name: string) => {
      const emitter = (eventBus() as any).eventEmitter_
      const received: { data: { id: string } }[] = []
      const listener = (event) => {
        received.push(event)
      }
      emitter.on(name, listener)

      return {
        until: async (count: number) => {
          for (let tries = 0; tries < 60 && received.length < count; tries++) {
            await new Promise((resolve) => setTimeout(resolve, 250))
          }
          return received
        },
        stop: () => emitter.removeListener(name, listener),
      }
    }

    const emitPlaced = (id: string) =>
      eventBus().emit({ name: "order.placed", data: { id } })

    /** Places an order of `quantity` gift cards; `code` pays with a gift card first. */
    const buyGiftCards = async (
      quantity: number,
      { provider = MANUAL, code }: { provider?: string; code?: string } = {}
    ) => {
      const cart = (
        await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            email: "buyer@customer.com",
            items: [{ variant_id: giftCardProduct.variants[0].id, quantity }],
          },
          storeHeaders
        )
      ).data.cart

      if (code) {
        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code },
          storeHeaders
        )
      }

      const paymentCollection = (
        await api.post(
          `/store/payment-collections`,
          { cart_id: cart.id },
          storeHeaders
        )
      ).data.payment_collection

      await api.post(
        `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
        { provider_id: provider },
        storeHeaders
      )

      const placed = TestEventUtils.waitSubscribersExecution(
        "order.placed",
        eventBus()
      )
      const { order } = (
        await api.post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
      ).data
      await placed

      return order
    }

    const giftCardsOf = async (orderId) =>
      (
        await api.get(
          `/admin/gift-cards?reference_id=${orderId}&fields=id,code,value,currency_code,reference,reference_id,line_item_id`,
          adminHeaders
        )
      ).data.gift_cards

    /** The order's cards once its events were handled: `count` of them, and no more after that. */
    const issuedAfterAll = async (orderId: string, count: number) => {
      for (let tries = 0; tries < 40; tries++) {
        if ((await giftCardsOf(orderId)).length >= count) {
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const giftCards = await giftCardsOf(orderId)
      expect(giftCards).toHaveLength(count)
      return giftCards
    }

    const collectionsOf = async (orderId: string) =>
      (
        await api.get(
          `/admin/orders/${orderId}?fields=id,*payment_collections,*payment_collections.payments,*payment_collections.payment_sessions`,
          adminHeaders
        )
      ).data.order.payment_collections

    /** Captures the order's payment, whole or in part: the money came in. */
    const capture = async (orderId: string, amount?: number) => {
      const [collection] = await collectionsOf(orderId)
      await api.post(
        `/admin/payments/${collection.payments[0].id}/capture`,
        amount ? { amount } : {},
        adminHeaders
      )
    }

    /** The provider says the pending payment came in. */
    const pendingPaymentCameIn = async (orderId: string) => {
      const [collection] = await collectionsOf(orderId)
      const session = collection.payment_sessions[0]
      await (
        getContainer().resolve(Modules.PAYMENT) as any
      ).updatePaymentSession({
        id: session.id,
        currency_code: "usd",
        amount: collection.amount,
        data: { payment_received: true },
      })
      return { session, amount: collection.amount }
    }

    const editQuantity = async (order, quantity: number) => {
      const path = `/admin/order-edits/${order.id}`
      await api.post(`/admin/order-edits`, { order_id: order.id }, adminHeaders)
      await api.post(
        `${path}/items/item/${order.items[0].id}`,
        { quantity },
        adminHeaders
      )
      await api.post(`${path}/request`, {}, adminHeaders)
      await api.post(`${path}/confirm`, {}, adminHeaders)
    }

    const newGiftCard = async (value: number) =>
      (
        await api.post(
          `/admin/gift-cards`,
          { currency_code: "usd", value },
          adminHeaders
        )
      ).data.gift_card

    describe("buying gift cards", () => {
      it("issues nothing while nobody paid, and one card per unit once the payment is captured", async () => {
        const order = await buyGiftCards(2)
        await issuedAfterAll(order.id, 0)

        await capture(order.id)

        const giftCards = await issuedAfterAll(order.id, 2)
        expect(new Set(giftCards.map((gc) => gc.code)).size).toBe(2)
        giftCards.forEach((gc) =>
          expect(gc).toEqual(
            expect.objectContaining({
              value: 1000,
              currency_code: "usd",
              reference: "order",
              reference_id: order.id,
              line_item_id: order.items[0].id,
            })
          )
        )
      })

      it("issues them when the order is placed, with a payment a card holds", async () => {
        const order = await buyGiftCards(2, { provider: CARD })

        await issuedAfterAll(order.id, 2)

        // Capturing it later issues no more.
        await capture(order.id)
        await issuedAfterAll(order.id, 2)
      })

      it("issues them when the order is placed, with a gift card that covers it all", async () => {
        const { code } = await newGiftCard(5000)

        const order = await buyGiftCards(1, { code })

        await issuedAfterAll(order.id, 1)
      })

      it("waits for the rest when a gift card covers only a part", async () => {
        const { code } = await newGiftCard(400)

        const order = await buyGiftCards(1, { code })
        await issuedAfterAll(order.id, 0)

        await capture(order.id)
        const [giftCard] = await issuedAfterAll(order.id, 1)
        expect(giftCard.value).toBe(1000)
      })

      it("waits for the last part of a payment that comes in parts", async () => {
        const order = await buyGiftCards(1)

        await capture(order.id, 400)
        await issuedAfterAll(order.id, 0)

        await capture(order.id, 600)
        await issuedAfterAll(order.id, 1)
      })

      it("issues them once an order placed from a draft is marked as paid", async () => {
        const draft = (
          await api.post(
            `/admin/draft-orders`,
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              email: "buyer@customer.com",
              items: [
                { variant_id: giftCardProduct.variants[0].id, quantity: 1 },
              ],
            },
            adminHeaders
          )
        ).data.draft_order
        await api.post(
          `/admin/draft-orders/${draft.id}/convert-to-order`,
          {},
          adminHeaders
        )
        await issuedAfterAll(draft.id, 0)

        let [collection] = await collectionsOf(draft.id)
        collection ??= (
          await api.post(
            `/admin/payment-collections`,
            { order_id: draft.id, amount: 1000 },
            adminHeaders
          )
        ).data.payment_collection
        await api.post(
          `/admin/payment-collections/${collection.id}/mark-as-paid`,
          { order_id: draft.id },
          adminHeaders
        )

        await issuedAfterAll(draft.id, 1)
      })

      it("issues them when a pending payment comes in by the provider's webhook", async () => {
        const order = await buyGiftCards(1, { provider: PENDING })
        await issuedAfterAll(order.id, 0)

        const { session, amount } = await pendingPaymentCameIn(order.id)
        await processPaymentWorkflow(getContainer()).run({
          input: {
            action: PaymentActions.SUCCESSFUL,
            data: { session_id: session.id, amount },
          },
        })

        await issuedAfterAll(order.id, 1)
      })

      it.each([
        [
          "the provider's webhook",
          (order, { session, amount }) =>
            processPaymentWorkflow(getContainer()).run({
              input: {
                action: PaymentActions.AUTHORIZED,
                data: { session_id: session.id, amount },
              },
            }),
        ],
        [
          "the team's check",
          (order, { session }) =>
            api.post(
              `/admin/orders/${order.id}/payment-sessions/authorize`,
              { payment_session_id: session.id },
              adminHeaders
            ),
        ],
      ])(
        "issues them when a pending payment is held by %s",
        async (_, authorize) => {
          const order = await buyGiftCards(1, { provider: PENDING })
          await issuedAfterAll(order.id, 0)

          await authorize(order, await pendingPaymentCameIn(order.id))
          await issuedAfterAll(order.id, 1)

          await capture(order.id)
          await issuedAfterAll(order.id, 1)
        }
      )

      it("issues them when a credit on the order covers what was left to pay", async () => {
        const order = await buyGiftCards(1)
        await capture(order.id, 400)
        await issuedAfterAll(order.id, 0)

        await api.post(
          `/admin/orders/${order.id}/credit-lines`,
          { amount: 600, reference: "order", reference_id: order.id },
          adminHeaders
        )

        await issuedAfterAll(order.id, 1)
      })

      it("issues a card added to a paid order once the difference is paid", async () => {
        const order = await buyGiftCards(1, { provider: CARD })
        await capture(order.id)
        await issuedAfterAll(order.id, 1)

        await editQuantity(order, 2)
        await issuedAfterAll(order.id, 1)

        const owed = (await collectionsOf(order.id)).find(
          ({ status }) => status === "not_paid"
        )
        await api.post(
          `/admin/payment-collections/${owed.id}/mark-as-paid`,
          { order_id: order.id },
          adminHeaders
        )
        await issuedAfterAll(order.id, 2)
      })

      it("issues what stays bought once an edit takes off what was owed", async () => {
        const order = await buyGiftCards(2)
        await capture(order.id, 1000)
        await issuedAfterAll(order.id, 0)

        await editQuantity(order, 1)

        await issuedAfterAll(order.id, 1)
      })

      it("never issues one for a canceled order, nor when a payment comes in later", async () => {
        const order = await buyGiftCards(1, { provider: PENDING })
        await api.post(`/admin/orders/${order.id}/cancel`, {}, adminHeaders)
        await emitPlaced(order.id)
        await issuedAfterAll(order.id, 0)

        const { session, amount } = await pendingPaymentCameIn(order.id)
        await processPaymentWorkflow(getContainer()).run({
          input: {
            action: PaymentActions.SUCCESSFUL,
            data: { session_id: session.id, amount },
          },
        })

        await issuedAfterAll(order.id, 0)
      })

      it("issues no more cards when its events are delivered again, or at once", async () => {
        const order = await buyGiftCards(2)

        await Promise.all([
          capture(order.id),
          ...[1, 2, 3].map(() => emitPlaced(order.id)),
        ])
        await Promise.all([1, 2, 3].map(() => emitPlaced(order.id)))

        await issuedAfterAll(order.id, 2)
      })

      it("announces each card bought with gift_card.created", async () => {
        const events = collect("gift_card.created")

        const order = await buyGiftCards(2)
        expect(await events.until(0)).toEqual([])
        await capture(order.id)

        const received = await events.until(2)
        const ids = (await issuedAfterAll(order.id, 2))
          .map((gc) => gc.id)
          .sort()
        expect(received.map((event) => event.data).sort(byId)).toEqual(
          ids.map((id) => ({ id }))
        )
        events.stop()
      })
    })

    describe("POST /admin/gift-cards", () => {
      it("announces the new card with gift_card.created", async () => {
        const events = collect("gift_card.created")

        const { gift_card } = (
          await api.post(
            `/admin/gift-cards`,
            { currency_code: "usd", value: 500 },
            adminHeaders
          )
        ).data

        expect((await events.until(1)).map((event) => event.data)).toEqual([
          { id: gift_card.id },
        ])
        events.stop()
      })
    })
  },
})
