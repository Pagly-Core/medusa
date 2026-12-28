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
    let shirt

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

      shirt = (
        await api.post(
          `/admin/products`,
          {
            title: "Shirt",
            status: ProductStatus.PUBLISHED,
            options: [{ title: "Size", values: ["M"] }],
            variants: [
              {
                title: "M",
                manage_inventory: false,
                options: { Size: "M" },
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

    /** Places an order of `quantity` gift cards, with a shirt beside them; `code` pays with a gift card first. */
    const buyGiftCards = async (
      quantity: number,
      {
        provider = MANUAL,
        code,
        withShirt = false,
      }: { provider?: string; code?: string; withShirt?: boolean } = {}
    ) => {
      const cart = (
        await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            email: "buyer@customer.com",
            items: [
              { variant_id: giftCardProduct.variants[0].id, quantity },
              ...(withShirt
                ? [{ variant_id: shirt.variants[0].id, quantity: 1 }]
                : []),
            ],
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

      // The looks at the order these two bring have ended once it is returned:
      // one still going would see what the case does next.
      const looked = Promise.all(
        [
          "order.placed",
          ...(provider !== PENDING && paymentCollection.amount > 0
            ? ["payment.payment.created"]
            : []),
        ].map((name) =>
          TestEventUtils.waitSubscribersExecution(name, eventBus())
        )
      )
      const { order } = (
        await api.post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
      ).data
      await looked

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

    /** What an edit or a return left to pay is marked as paid by hand. */
    const payWhatIsOwed = async (orderId: string) => {
      const owed = (await collectionsOf(orderId)).find(
        ({ status }) => status === "not_paid"
      )
      await api.post(
        `/admin/payment-collections/${owed.id}/mark-as-paid`,
        { order_id: orderId },
        adminHeaders
      )
    }

    /** Money given back from the order's payment. */
    const refund = async (
      orderId: string,
      amount: number,
      refund_reason_id?: string
    ) => {
      const [collection] = await collectionsOf(orderId)
      await api.post(
        `/admin/payments/${collection.payments[0].id}/refund`,
        { amount, refund_reason_id },
        adminHeaders
      )
    }

    const itemOf = (order, product) =>
      order.items.find((item) => item.product_id === product.id)

    /** What a return asked for arrives. */
    const receive = async (returnId: string, items) => {
      const path = `/admin/returns/${returnId}`
      await api.post(`${path}/receive`, {}, adminHeaders)
      await api.post(`${path}/receive-items`, { items }, adminHeaders)
      await api.post(`${path}/receive/confirm`, {}, adminHeaders)
    }

    /** One unit of the line comes back and is received; nothing is refunded yet. */
    const giveBack = async (order, item) => {
      const payload = { items: [{ id: item.id, quantity: 1 }] }
      // Only what left can come back, and a gift card isn't shipped.
      await (getContainer().resolve(Modules.ORDER) as any).registerFulfillment({
        order_id: order.id,
        items: payload.items,
      })

      const { return: created } = (
        await api.post(
          `/admin/returns`,
          { order_id: order.id },
          adminHeaders
        )
      ).data
      const path = `/admin/returns/${created.id}`
      await api.post(`${path}/request-items`, payload, adminHeaders)
      await api.post(`${path}/request`, { no_notification: true }, adminHeaders)
      await receive(created.id, payload.items)
    }

    /** While `work` runs, every look at the order for its cards fails, as with the server down. */
    const withoutIssuing = async (work: () => Promise<unknown>) => {
      const locking = getContainer().resolve(Modules.LOCKING)
      const real = locking.execute.bind(locking)
      const spy = jest
        .spyOn(locking, "execute")
        .mockImplementation((async (keys, job, args, context) => {
          if (String(keys).startsWith("issue-gift-cards:")) {
            throw new Error("down")
          }
          return real(keys, job, args, context)
        }) as never)
      try {
        await work()
        await new Promise((resolve) => setTimeout(resolve, 1000))
      } finally {
        spy.mockRestore()
      }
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

    const editQuantity = async (
      order,
      quantity: number,
      item = order.items[0]
    ) => {
      const path = `/admin/order-edits/${order.id}`
      await api.post(`/admin/order-edits`, { order_id: order.id }, adminHeaders)
      await api.post(
        `${path}/items/item/${item.id}`,
        { quantity },
        adminHeaders
      )
      await api.post(`${path}/request`, {}, adminHeaders)
      await api.post(`${path}/confirm`, {}, adminHeaders)
    }

    /** An order the team made from a draft, with one gift card unless told otherwise, and nothing paid. */
    const placeDraft = async (products = [giftCardProduct]) => {
      const draft = (
        await api.post(
          `/admin/draft-orders`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            email: "buyer@customer.com",
            shipping_address: { country_code: "us" },
            items: products.map(({ variants }) => ({
              variant_id: variants[0].id,
              quantity: 1,
            })),
          },
          adminHeaders
        )
      ).data.draft_order
      await api.post(
        `/admin/draft-orders/${draft.id}/convert-to-order`,
        {},
        adminHeaders
      )
      return draft
    }

    /** An order edit adds one gift card to the order. */
    const addGiftCardByEdit = async (orderId: string) => {
      const path = `/admin/order-edits/${orderId}`
      await api.post(`/admin/order-edits`, { order_id: orderId }, adminHeaders)
      await api.post(
        `${path}/items`,
        {
          items: [{ variant_id: giftCardProduct.variants[0].id, quantity: 1 }],
        },
        adminHeaders
      )
      await api.post(`${path}/request`, {}, adminHeaders)
      await api.post(`${path}/confirm`, {}, adminHeaders)
    }

    /** One unit of the order's shirt is exchanged for a gift card. Returns what makes the shirt arrive. */
    const exchangeShirtForGiftCard = async (orderId: string) => {
      const { order } = (
        await api.get(`/admin/orders/${orderId}`, adminHeaders)
      ).data
      const items = [{ id: itemOf(order, shirt).id, quantity: 1 }]
      await (getContainer().resolve(Modules.ORDER) as any).registerFulfillment({
        order_id: orderId,
        items,
      })

      const { exchange } = (
        await api.post(`/admin/exchanges`, { order_id: orderId }, adminHeaders)
      ).data
      const path = `/admin/exchanges/${exchange.id}`
      await api.post(`${path}/inbound/items`, { items }, adminHeaders)
      await api.post(
        `${path}/outbound/items`,
        {
          items: [{ variant_id: giftCardProduct.variants[0].id, quantity: 1 }],
        },
        adminHeaders
      )
      const { exchange: requested } = (
        await api.post(`${path}/request`, {}, adminHeaders)
      ).data
      return () => receive(requested.return_id, items)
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

        // Nothing is left to pay or to send, on its page and in the list.
        const done = { payment_status: "captured", fulfillment_status: "delivered" }
        const { data: page } = await api.get(
          `/admin/orders/${order.id}`,
          adminHeaders
        )
        expect(page.order).toMatchObject({ total: 0, ...done })
        const { data: list } = await api.get(
          `/admin/orders?id[]=${order.id}&fields=id`,
          adminHeaders
        )
        expect(list.orders).toEqual([expect.objectContaining(done)])
        // Read to know that, and not asked for.
        expect(list.orders[0]).not.toHaveProperty("total")
      })

      it("leaves an order of a gift card and a shirt to be prepared", async () => {
        const order = await buyGiftCards(1, { withShirt: true })
        await capture(order.id)
        await issuedAfterAll(order.id, 1)

        const { data } = await api.get(
          `/admin/orders/${order.id}`,
          adminHeaders
        )
        expect(data.order).toMatchObject({
          payment_status: "captured",
          fulfillment_status: "not_fulfilled",
        })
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
        const draft = await placeDraft()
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

      it("issues none for a line of the storefront plugin that nobody listed", async () => {
        const order = await buyGiftCards(1)
        await capture(order.id, 400)

        await api.post(
          `/admin/orders/${order.id}/credit-lines`,
          {
            amount: 600,
            reference: "pagly_one_nobody_listed",
            reference_id: order.id,
          },
          adminHeaders
        )

        await issuedAfterAll(order.id, 0)
      })

      it("issues a card added to a paid order once the difference is paid", async () => {
        const order = await buyGiftCards(1, { provider: CARD })
        await capture(order.id)
        await issuedAfterAll(order.id, 1)

        await editQuantity(order, 2)
        await issuedAfterAll(order.id, 1)

        await payWhatIsOwed(order.id)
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

      describe("money that came in and went back", () => {
        const reasonOf = async (label: string, code: string) =>
          (
            await api.post(
              `/admin/refund-reasons`,
              { label, code },
              adminHeaders
            )
          ).data.refund_reason

        it.each([
          "no reason",
          "a reason",
          "a reason renamed since",
          "a reason deleted since",
        ])(
          "pays for no card once the rest is taken off the order: refunded with %s",
          async (kind) => {
            const order = await buyGiftCards(1, { withShirt: true })
            const reason =
              kind === "no reason"
                ? undefined
                : await reasonOf("Changed their mind", "changed-mind")
            await capture(order.id, 1000)
            await refund(order.id, 1000, reason?.id)
            if (kind.endsWith("deleted since")) {
              await api.delete(
                `/admin/refund-reasons/${reason.id}`,
                adminHeaders
              )
            }
            if (kind.endsWith("renamed since")) {
              await api.post(
                `/admin/refund-reasons/${reason.id}`,
                { label: "Regret" },
                adminHeaders
              )
            }

            await editQuantity(order, 0, itemOf(order, shirt))
            await emitPlaced(order.id)

            await issuedAfterAll(order.id, 0)
          }
        )

        it("pays for no card with what came in after it", async () => {
          const order = await buyGiftCards(1)
          await capture(order.id, 400)
          await refund(order.id, 400)
          await capture(order.id, 600)

          await issuedAfterAll(order.id, 0)
        })

        it("pays for no card when the refund is what makes the order be looked at", async () => {
          const order = await buyGiftCards(1)
          await withoutIssuing(() => capture(order.id))

          await refund(order.id, 1000)
          await emitPlaced(order.id)

          await issuedAfterAll(order.id, 0)
        })

        it("pays for no card with what is left of a hold", async () => {
          let order
          await withoutIssuing(async () => {
            order = await buyGiftCards(1, { provider: CARD })
            await capture(order.id, 400)
            await refund(order.id, 400)
          })

          await emitPlaced(order.id)

          await issuedAfterAll(order.id, 0)
        })

        it("still pays for the card when only the shirt was returned and refunded", async () => {
          const order = await buyGiftCards(1, { withShirt: true })
          await withoutIssuing(async () => {
            await capture(order.id)
            await giveBack(order, itemOf(order, shirt))
            await refund(order.id, 1000)
          })
          await issuedAfterAll(order.id, 0)

          await emitPlaced(order.id)

          const [giftCard] = await issuedAfterAll(order.id, 1)
          expect(giftCard.value).toBe(1000)
        })

        it("still pays for the card when the shirt was refunded in store credit", async () => {
          const order = await buyGiftCards(1, { withShirt: true })
          await withoutIssuing(async () => {
            await capture(order.id)
            await giveBack(order, itemOf(order, shirt))
            // Only a customer with an account has store credit.
            await dbConnection.raw(
              `update customer set has_account = true where email = ?`,
              [order.email]
            )
            await api.post(
              `/admin/orders/${order.id}/credit-lines`,
              { amount: -1000, reference: "refund", reference_id: order.id },
              adminHeaders
            )
          })

          await emitPlaced(order.id)

          await issuedAfterAll(order.id, 1)
        })
      })

      // A bank transfer takes days, and what was sold stays sold.
      describe.each([
        [
          "deleted",
          () =>
            api.delete(`/admin/products/${giftCardProduct.id}`, adminHeaders),
        ],
        [
          "no longer a gift card",
          () =>
            api.post(
              `/admin/products/${giftCardProduct.id}`,
              { is_giftcard: false },
              adminHeaders
            ),
        ],
      ])("with the product %s before the payment came", (_, change) => {
        it("issues what the cart bought", async () => {
          const order = await buyGiftCards(2)
          await change()

          await capture(order.id)

          await issuedAfterAll(order.id, 2)
        })

        it("issues what a draft and an edit added", async () => {
          const order = await placeDraft()
          await addGiftCardByEdit(order.id)
          await change()

          await payWhatIsOwed(order.id)

          await issuedAfterAll(order.id, 2)
        })
      })

      // As in a cart: a gift card is money, taxed when it is spent. The shirt beside it keeps its tax.
      describe.each([
        ["added to the price", false, 1100],
        ["already in the price", true, 1000],
      ])("with the tax %s", (_, is_tax_inclusive, shirtTotal) => {
        beforeEach(async () => {
          await api.post(
            `/admin/tax-regions`,
            {
              country_code: "us",
              provider_id: "tp_system",
              default_tax_rate: { code: "vat", name: "VAT", rate: 10 },
            },
            adminHeaders
          )
          await api.post(
            `/admin/price-preferences`,
            { attribute: "currency_code", value: "usd", is_tax_inclusive },
            adminHeaders
          )
        })

        it.each([
          [
            "a draft",
            async () => ({ id: (await placeDraft([shirt, giftCardProduct])).id }),
          ],
          [
            "an order edit",
            async () => {
              const { id } = await placeDraft([shirt])
              await addGiftCardByEdit(id)
              return { id }
            },
          ],
          [
            "an exchange",
            async () => {
              const { id } = await placeDraft([shirt])
              return { id, shirtArrives: await exchangeShirtForGiftCard(id) }
            },
          ],
        ] as [
          string,
          () => Promise<{ id: string; shirtArrives?: () => Promise<void> }>
        ][])("charges none on a gift card added by %s", async (_, place) => {
          const { id, shirtArrives } = await place()

          const { order } = (
            await api.get(
              `/admin/orders/${id}?fields=id,total,tax_total,*items,*items.tax_lines`,
              adminHeaders
            )
          ).data
          expect(itemOf(order, giftCardProduct)).toMatchObject({
            is_tax_inclusive,
            tax_lines: [],
            tax_total: 0,
            subtotal: 1000,
            total: 1000,
          })
          expect(itemOf(order, shirt)).toMatchObject({
            is_tax_inclusive,
            tax_lines: [expect.objectContaining({ rate: 10 })],
            total: shirtTotal,
          })
          expect(order.total).toBe(1000 + shirtTotal)

          await payWhatIsOwed(id)
          if (shirtArrives) {
            // The order is still owed for the shirt until it is back.
            await issuedAfterAll(id, 0)
            await shirtArrives()
          }

          const [giftCard] = await issuedAfterAll(id, 1)
          expect(giftCard.value).toBe(1000)
        })
      })

      it("issues a card exchanged for a paid shirt once the shirt is back", async () => {
        const order = await placeDraft([shirt])
        await payWhatIsOwed(order.id)
        const shirtArrives = await exchangeShirtForGiftCard(order.id)
        await issuedAfterAll(order.id, 0)

        await shirtArrives()

        await issuedAfterAll(order.id, 1)
      })

      it("issues the card once a shirt that nobody paid for comes back", async () => {
        const order = await buyGiftCards(1, { withShirt: true })
        await capture(order.id, 1000)
        await issuedAfterAll(order.id, 0)

        await giveBack(order, itemOf(order, shirt))

        await issuedAfterAll(order.id, 1)
      })

      it("issues each card at its own price when one of them came back before the payment", async () => {
        const order = await buyGiftCards(3, { withShirt: true })
        await giveBack(order, itemOf(order, giftCardProduct))
        await issuedAfterAll(order.id, 0)

        // The return left another amount to pay.
        await payWhatIsOwed(order.id)

        const giftCards = await issuedAfterAll(order.id, 2)
        expect(giftCards.map(({ value }) => value)).toEqual([1000, 1000])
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
