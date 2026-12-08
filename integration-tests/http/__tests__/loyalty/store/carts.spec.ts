import {
  addGiftCardToCartWorkflow,
  holdCartDebitsWorkflow,
  releaseHeldCartDebitsWorkflow,
} from "@medusajs/loyalty-plugin/workflows"
import { processPaymentWorkflow } from "@medusajs/core-flows"
import { MedusaError, Modules, ProductStatus } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { createAuthenticatedCustomer } from "../../../../modules/helpers/create-authenticated-customer"

jest.setTimeout(60 * 1000)

const giftCardPayload = {
  currency_code: "usd",
  value: 400,
  code: "TEST1",
  line_item_id: "lin_123",
}

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, api, getContainer, dbUtils }) => {
    let customer
    let giftCard
    let product
    let storeHeaders
    let cart
    let cheapVariant
    let veryCheapVariant
    let expensiveVariant
    let region
    let salesChannel

    beforeAll(async () => {
      await createAdminUser(dbConnection, adminHeaders, getContainer())
      const publishableKey = await generatePublishableKey(getContainer())
      storeHeaders = generateStoreHeaders({ publishableKey })

      product = (
        await api.post(
          `/admin/products`,
          {
            title: "test product 1",
            status: ProductStatus.PUBLISHED,
            options: [{ title: "size", values: ["large", "small"] }],
            variants: [
              {
                title: "expensive",
                manage_inventory: false,
                options: {
                  size: "large",
                },
                prices: [{ amount: 800, currency_code: "usd" }],
              },
              {
                title: "cheap",
                manage_inventory: false,
                options: {
                  size: "large",
                },
                prices: [{ amount: 400, currency_code: "usd" }],
              },
              {
                title: "very cheap",
                manage_inventory: false,
                options: {
                  size: "large",
                },
                prices: [{ amount: 200, currency_code: "usd" }],
              },
            ],
          },
          adminHeaders
        )
      ).data.product

      cheapVariant = product.variants.find((v) => v.title === "cheap")
      expensiveVariant = product.variants.find((v) => v.title === "expensive")
      veryCheapVariant = product.variants.find((v) => v.title === "very cheap")

      giftCard = (
        await api.post(
          `/admin/gift-cards`,
          { ...giftCardPayload },
          adminHeaders
        )
      ).data.gift_card

      salesChannel = (
        await api.post(
          `/admin/sales-channels`,
          { name: "test-sales-channel" },
          adminHeaders
        )
      ).data.sales_channel

      region = (
        await api.post(
          "/admin/regions",
          {
            payment_providers: ["pp_system_default"],
            name: "test-region",
            currency_code: "usd",
          },
          adminHeaders
        )
      ).data.region

      const {
        data: { cart: cart2 },
      } = await api.post(
        `/store/carts`,
        {
          region_id: region.id,
          sales_channel_id: salesChannel.id,
          items: [{ variant_id: expensiveVariant.id, quantity: 1 }],
        },
        storeHeaders
      )

      cart = cart2

      await dbUtils.snapshot()
    })

    describe("POST /store/carts/:id/gift-cards", () => {
      it("should successfully add a gift card to a cart", async () => {
        const {
          data: { cart: cartWithGiftCard },
        } = await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard.code },
          storeHeaders
        )

        expect(cartWithGiftCard).toEqual(
          expect.objectContaining({
            total: 400,
            original_total: 800,
            credit_line_total: 400,
            gift_cards: expect.arrayContaining([
              expect.objectContaining({ id: giftCard.id }),
            ]),
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
            ]),
          })
        )

        const giftCard2 = (
          await api.post(
            `/admin/gift-cards`,
            { ...giftCardPayload, code: "TEST-2" },
            adminHeaders
          )
        ).data.gift_card

        const {
          data: { cart: cartWithGiftCard2 },
        } = await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard2.code },
          storeHeaders
        )

        expect(cartWithGiftCard2).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 800,
            credit_line_total: 800,
            gift_cards: expect.arrayContaining([
              expect.objectContaining({ id: giftCard.id }),
              expect.objectContaining({ id: giftCard2.id }),
            ]),
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard2.id,
              }),
            ]),
          })
        )

        // Should not add gift card when total is 0
        const giftCard3 = (
          await api.post(
            `/admin/gift-cards`,
            { ...giftCardPayload, code: "TEST-3" },
            adminHeaders
          )
        ).data.gift_card

        const {
          data: { cart: cartWithGiftCard3 },
        } = await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard3.code },
          storeHeaders
        )

        expect(cartWithGiftCard3.credit_lines).toHaveLength(2)
        expect(cartWithGiftCard3.gift_cards).toHaveLength(2)
        expect(cartWithGiftCard3).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 800,
            credit_line_total: 800,
            gift_cards: expect.arrayContaining([
              expect.objectContaining({ id: giftCard.id }),
              expect.objectContaining({ id: giftCard2.id }),
            ]),
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard2.id,
              }),
            ]),
          })
        )
      })

      it("should throw error when adding a gift card that does not exist", async () => {
        const { response } = await api
          .post(
            `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
            { code: "does-not-exist" },
            storeHeaders
          )
          .catch((err) => err)

        expect(response.data.message).toEqual(
          "Gift card (does-not-exist) not found"
        )
      })

      describe("validate hook", () => {
        let rejectGiftCards = false
        const hookCallback = jest.fn()

        // hook handlers cannot be deregistered, so the handler is registered
        // once and gated on a flag each test resets
        addGiftCardToCartWorkflow.hooks.validate((data) => {
          hookCallback(data)

          if (rejectGiftCards) {
            throw new MedusaError(
              MedusaError.Types.NOT_ALLOWED,
              "Gift cards are not accepted on this cart"
            )
          }
        })

        afterEach(() => {
          rejectGiftCards = false
          hookCallback.mockClear()
        })

        it("should run the hook with the cart and gift cards", async () => {
          await api.post(
            `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
            { code: giftCard.code },
            storeHeaders
          )

          expect(hookCallback).toHaveBeenCalledWith(
            expect.objectContaining({
              input: { code: giftCard.code, cart_id: cart.id },
              cart: expect.objectContaining({ id: cart.id }),
              giftCards: [expect.objectContaining({ id: giftCard.id })],
            })
          )
        })

        it("should reject the gift card when the hook throws", async () => {
          rejectGiftCards = true

          const { response } = await api
            .post(
              `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
              { code: giftCard.code },
              storeHeaders
            )
            .catch((err) => err)

          expect(response.data.message).toEqual(
            "Gift cards are not accepted on this cart"
          )

          // Pagly: store reads list gift card fields one by one.
          const {
            data: { cart: cartAfterRejection },
          } = await api.get(
            `/store/carts/${cart.id}?fields=+credit_line_total,+gift_cards.id`,
            storeHeaders
          )

          expect(cartAfterRejection.credit_lines).toHaveLength(0)
          expect(cartAfterRejection.gift_cards).toHaveLength(0)
        })
      })
    })

    describe("DELETE /store/carts/:id/gift-cards", () => {
      let giftCard2

      beforeEach(async () => {
        await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard.code },
          storeHeaders
        )

        giftCard2 = (
          await api.post(
            `/admin/gift-cards`,
            { ...giftCardPayload, code: "TEST-2" },
            adminHeaders
          )
        ).data.gift_card

        await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard2.code },
          storeHeaders
        )
      })

      it("should successfully remove a gift card from a cart", async () => {
        const {
          data: { cart: cartWithGiftCard },
        } = await api.delete(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          {
            data: {
              code: giftCard.code,
            },
            ...storeHeaders,
          }
        )

        expect(cartWithGiftCard.gift_cards).toHaveLength(1)
        expect(cartWithGiftCard.credit_lines).toHaveLength(1)
        expect(cartWithGiftCard).toEqual(
          expect.objectContaining({
            total: 400,
            original_total: 800,
            credit_line_total: 400,
            gift_cards: expect.arrayContaining([
              expect.objectContaining({ id: giftCard2.id }),
            ]),
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard2.id,
              }),
            ]),
          })
        )

        const {
          data: { cart: cartWithGiftCard2 },
        } = await api.delete(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          {
            data: {
              code: giftCard2.code,
            },
            ...storeHeaders,
          }
        )

        expect(cartWithGiftCard2).toEqual(
          expect.objectContaining({
            total: 800,
            original_total: 800,
            credit_line_total: 0,
            gift_cards: [],
            credit_lines: [],
          })
        )
      })

      it("should throw error when adding a gift card that does not exist", async () => {
        const { response } = await api
          .delete(
            `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
            {
              data: {
                code: "does-not-exist",
              },
              ...storeHeaders,
            }
          )
          .catch((err) => err)

        expect(response.data.message).toEqual(
          "Gift card (does-not-exist) not found in cart"
        )
      })
    })

    describe("POST /store/carts/:id/line-items/:id", () => {
      let largeGiftCard

      beforeEach(async () => {
        await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard.code },
          storeHeaders
        )

        await api.post(
          `/store/payment-collections`,
          { cart_id: cart.id },
          storeHeaders
        )

        largeGiftCard = (
          await api.post(
            `/admin/gift-cards`,
            {
              ...giftCardPayload,
              code: "LARGE",
              value: 1000,
            },
            adminHeaders
          )
        ).data.gift_card
      })

      it("should refresh gift cards", async () => {
        const {
          data: { cart: cartWithGiftCard },
        } = await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: largeGiftCard.code },
          storeHeaders
        )

        expect(cartWithGiftCard.credit_lines).toHaveLength(2)
        expect(cartWithGiftCard.gift_cards).toHaveLength(2)
        expect(cartWithGiftCard).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 800,
            credit_line_total: 800,
            gift_cards: expect.arrayContaining([
              expect.objectContaining({ id: giftCard.id }),
              expect.objectContaining({ id: largeGiftCard.id }),
            ]),
            payment_collection: expect.objectContaining({
              amount: 0,
            }),
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: largeGiftCard.id,
              }),
            ]),
          })
        )

        const {
          data: { cart: updatedCart },
        } = await api.post(
          `/store/carts/${cart.id}/line-items?fields=+credit_line_total,+gift_cards.id,+gift_cards.code,+payment_collection.id`,
          { quantity: 1, variant_id: cheapVariant.id },
          storeHeaders
        )

        expect(updatedCart.credit_lines).toHaveLength(2)
        expect(updatedCart.gift_cards).toHaveLength(2)
        expect(updatedCart).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 1200,
            credit_line_total: 1200,
            gift_cards: expect.arrayContaining([
              expect.objectContaining({ id: giftCard.id }),
              expect.objectContaining({ id: largeGiftCard.id }),
            ]),
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
              expect.objectContaining({
                amount: 800,
                reference: "gift-card",
                reference_id: largeGiftCard.id,
              }),
            ]),
            payment_collection: expect.objectContaining({
              amount: 0,
            }),
          })
        )
      })
    })

    describe("POST /store/carts/:id/complete", () => {
      let largeGiftCard

      beforeEach(async () => {
        await api.post(
          `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
          { code: giftCard.code },
          storeHeaders
        )

        await api.post(
          `/store/payment-collections`,
          { cart_id: cart.id },
          storeHeaders
        )

        largeGiftCard = (
          await api.post(
            `/admin/gift-cards`,
            {
              ...giftCardPayload,
              code: "LARGE",
              value: 1000,
            },
            adminHeaders
          )
        ).data.gift_card
      })

      it("should debit (anonymous) store credit accounts upon cart completion", async () => {
        const {
          data: { cart: updatedCart },
        } = await api.post(
          `/store/carts/${cart.id}/line-items?fields=+credit_line_total,+gift_cards.id,+gift_cards.code,+payment_collection.id`,
          { quantity: 1, variant_id: cheapVariant.id },
          storeHeaders
        )

        let giftCardWithStoreCreditAccount = (
          await api.get(
            `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
            storeHeaders
          )
        ).data.gift_card

        expect(giftCardWithStoreCreditAccount).toEqual(
          expect.objectContaining({
            status: "redeemed",
            code: "TEST1",
            value: 400,
            store_credit_account: expect.objectContaining({
              balance: 400,
              credits: 400,
              debits: 0,
            }),
          })
        )

        expect(updatedCart.credit_lines).toHaveLength(1)
        expect(updatedCart.gift_cards).toHaveLength(1)
        expect(updatedCart).toEqual(
          expect.objectContaining({
            total: 800,
            original_total: 1200,
            credit_line_total: 400,
            payment_collection: expect.objectContaining({
              amount: 800,
            }),
          })
        )

        await api.post(
          `/store/payment-collections/${updatedCart.payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        const {
          data: { order },
        } = await api.post(
          `/store/carts/${updatedCart.id}/complete`,
          {},
          storeHeaders
        )

        expect(order).toEqual(
          expect.objectContaining({
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
            ]),
          })
        )

        giftCardWithStoreCreditAccount = (
          await api.get(
            `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
            storeHeaders
          )
        ).data.gift_card

        expect(giftCardWithStoreCreditAccount).toEqual(
          expect.objectContaining({
            status: "redeemed",
            code: "TEST1",
            value: 400,
            store_credit_account: expect.objectContaining({
              balance: 0,
              credits: 400,
              debits: 400,
            }),
          })
        )
      })

      it("should give the gift card its part back when the charge is declined, and take it once when the retry pays", async () => {
        const {
          data: { cart: updatedCart },
        } = await api.post(
          `/store/carts/${cart.id}/line-items?fields=+credit_line_total,+payment_collection.id`,
          { quantity: 1, variant_id: cheapVariant.id },
          storeHeaders
        )
        await api.post(
          `/store/payment-collections/${updatedCart.payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )
        const accountOf = async () =>
          (
            await api.get(
              `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
              storeHeaders
            )
          ).data.gift_card.store_credit_account

        const payment = getContainer().resolve(Modules.PAYMENT)
        let atCharge
        jest
          .spyOn(payment, "authorizePaymentSession")
          .mockImplementationOnce(async () => {
            atCharge = await accountOf()
            throw new Error("Payment declined")
          })

        const declined = await api
          .post(`/store/carts/${updatedCart.id}/complete`, {}, storeHeaders)
          .then(
            (response) => response.data,
            (error) => error.response.data
          )
        jest.restoreAllMocks()

        expect(declined.type).not.toEqual("order")
        expect(atCharge).toEqual(
          expect.objectContaining({ balance: 0, debits: 400 })
        )
        // Given back by undoing the debit: no credit is added.
        expect(await accountOf()).toEqual(
          expect.objectContaining({ balance: 400, credits: 400, debits: 0 })
        )

        const {
          data: { order },
        } = await api.post(
          `/store/carts/${updatedCart.id}/complete`,
          {},
          storeHeaders
        )

        expect(order.id).toBeDefined()
        expect(await accountOf()).toEqual(
          expect.objectContaining({ balance: 0, credits: 400, debits: 400 })
        )
      })

      describe("a debit a failed checkout left behind (the undo failed, or the process died before it)", () => {
        const payingCart = async () => {
          const {
            data: { cart: updatedCart },
          } = await api.post(
            `/store/carts/${cart.id}/line-items?fields=+payment_collection.id`,
            { quantity: 1, variant_id: cheapVariant.id },
            storeHeaders
          )
          await api.post(
            `/store/payment-collections/${updatedCart.payment_collection.id}/payment-sessions`,
            { provider_id: "pp_system_default" },
            storeHeaders
          )
          return updatedCart
        }
        const accountOf = async () =>
          (
            await api.get(
              `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
              storeHeaders
            )
          ).data.gift_card.store_credit_account
        const liveCartDebits = async (cartId: string) =>
          (
            await dbConnection.raw(
              `select id from store_credit_account_transaction where reference = 'cart' and reference_id = ? and type = 'debit' and deleted_at is null`,
              [cartId]
            )
          ).rows

        afterEach(() => jest.restoreAllMocks())

        it("takes the card's part once on the paying retry when the undo of the declined attempt failed", async () => {
          const paying = await payingCart()
          const storeCredit = getContainer().resolve("store_credit")
          let undoFails = false
          for (const method of ["deleteTransactions", "releaseCartDebits"]) {
            if (typeof storeCredit[method] === "function") {
              const real = storeCredit[method].bind(storeCredit)
              jest.spyOn(storeCredit, method).mockImplementation(async (...args) => {
                if (undoFails) {
                  undoFails = false
                  throw new Error("The database went away")
                }
                return real(...args)
              })
            }
          }
          jest
            .spyOn(getContainer().resolve(Modules.PAYMENT), "authorizePaymentSession")
            .mockImplementationOnce(async () => {
              undoFails = true
              throw new Error("Payment declined")
            })
          await api
            .post(`/store/carts/${paying.id}/complete`, {}, storeHeaders)
            .catch(() => undefined)
          undoFails = false
          // The undo failed: the debit is still there.
          expect(await liveCartDebits(paying.id)).toHaveLength(1)

          const retry = await api
            .post(`/store/carts/${paying.id}/complete`, {}, storeHeaders)
            .then(
              (response) => response.data,
              (error) => error.response.data
            )

          expect(retry.type).toEqual("order")
          expect(await accountOf()).toEqual(
            expect.objectContaining({ balance: 0, credits: 400, debits: 400 })
          )
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })

        it("takes the card's part once when a debit from a checkout that died is still on the cart", async () => {
          const paying = await payingCart()
          const account = await accountOf()
          // What a process that died between the debit and its undo leaves: a live debit for this cart.
          await getContainer()
            .resolve("store_credit")
            .debitAccounts([
              {
                account_id: account.id,
                amount: 400,
                reference: "cart",
                reference_id: paying.id,
                note: "Gift card usage",
              },
            ])

          const placed = await api
            .post(`/store/carts/${paying.id}/complete`, {}, storeHeaders)
            .then(
              (response) => response.data,
              (error) => error.response.data
            )

          expect(placed.type).toEqual("order")
          expect(await accountOf()).toEqual(
            expect.objectContaining({ balance: 0, credits: 400, debits: 400 })
          )
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })
      })

      describe("a charge with no final answer yet (timed out, 3DS owed): the card's part stays held", () => {
        const payingCart = async () => {
          const {
            data: { cart: updatedCart },
          } = await api.post(
            `/store/carts/${cart.id}/line-items?fields=+payment_collection.id`,
            { quantity: 1, variant_id: cheapVariant.id },
            storeHeaders
          )
          const {
            data: { payment_collection },
          } = await api.post(
            `/store/payment-collections/${updatedCart.payment_collection.id}/payment-sessions`,
            { provider_id: "pp_system_default" },
            storeHeaders
          )
          return { paying: updatedCart, sessionId: payment_collection.payment_sessions[0].id as string }
        }
        const accountOf = async () =>
          (
            await api.get(
              `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
              storeHeaders
            )
          ).data.gift_card.store_credit_account
        const liveCartDebits = async (cartId: string) =>
          (
            await dbConnection.raw(
              `select id from store_credit_account_transaction where reference = 'cart' and reference_id = ? and type = 'debit' and deleted_at is null`,
              [cartId]
            )
          ).rows
        const complete = (cartId: string) =>
          api.post(`/store/carts/${cartId}/complete`, {}, storeHeaders).then(
            (response) => response.data,
            (error) => error.response.data
          )
        /** What the payment plugin does when the charge times out: it holds the cart's debits for that session. */
        const chargeTimesOut = (cartId: string, sessionId: string) =>
          jest
            .spyOn(getContainer().resolve(Modules.PAYMENT), "authorizePaymentSession")
            .mockImplementationOnce(async () => {
              await getContainer().resolve("store_credit").holdCartDebits(cartId, sessionId)
              throw new Error("Timed out waiting for the provider")
            })

        afterEach(() => jest.restoreAllMocks())

        it("keeps the part taken, so the card can't be spent elsewhere, and the late success places the order with it, taken once", async () => {
          const { paying, sessionId } = await payingCart()
          chargeTimesOut(paying.id, sessionId)

          expect((await complete(paying.id)).type).not.toEqual("order")
          jest.restoreAllMocks()

          // Held: the balance still counts the part, and no other cart can take it.
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, debits: 400 }))
          const {
            data: { cart: elsewhere },
          } = await api.post(
            `/store/carts`,
            { region_id: region.id, sales_channel_id: salesChannel.id, items: [{ variant_id: cheapVariant.id, quantity: 1 }] },
            storeHeaders
          )
          const spent = await api
            .post(`/store/carts/${elsewhere.id}/gift-cards`, { code: giftCard.code }, storeHeaders)
            .then(
              () => null,
              (error) => error.response.status
            )
          expect(spent).toEqual(400)

          // The provider's late answer: authorized (the payment webhook).
          await processPaymentWorkflow(getContainer()).run({
            input: { action: "authorized", data: { session_id: sessionId, amount: 800 } },
          })

          const orders = await dbConnection.raw(`select order_id from order_cart where cart_id = ? and deleted_at is null`, [paying.id])
          expect(orders.rows).toHaveLength(1)
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, credits: 400, debits: 400 }))
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })

        it("places the late success with the part held even when the card expired meanwhile", async () => {
          const { paying, sessionId } = await payingCart()
          chargeTimesOut(paying.id, sessionId)
          await complete(paying.id)
          jest.restoreAllMocks()
          // Held: still taken after the failed completion.
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, debits: 400 }))
          await dbConnection.raw(`update loyalty_gift_card set expires_at = now() - interval '1 day' where id = ?`, [giftCard.id])

          const placed = await complete(paying.id)

          expect(placed.type).toEqual("order")
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, credits: 400, debits: 400 }))
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })

        it("takes nothing twice when the shopper retries: the held part is the one the order uses", async () => {
          const { paying, sessionId } = await payingCart()
          chargeTimesOut(paying.id, sessionId)
          await complete(paying.id)
          jest.restoreAllMocks()
          // Held: still taken after the failed completion.
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, debits: 400 }))

          const placed = await complete(paying.id)

          expect(placed.type).toEqual("order")
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, credits: 400, debits: 400 }))
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })

        it("keeps the card's line as it was when the cart changes while the part is held", async () => {
          const { paying, sessionId } = await payingCart()
          chargeTimesOut(paying.id, sessionId)
          await complete(paying.id)
          jest.restoreAllMocks()
          // Held: still taken after the failed completion.
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, debits: 400 }))

          const {
            data: { cart: changed },
          } = await api.post(
            `/store/carts/${paying.id}/line-items?fields=+credit_lines.amount,+credit_lines.reference,+credit_line_total`,
            { quantity: 1, variant_id: veryCheapVariant.id },
            storeHeaders
          )

          expect(changed.credit_lines.filter((line) => line.reference === "gift-card").map((line) => line.amount)).toEqual([400])
        })

        it("gives the part back on the provider's final failure", async () => {
          const { paying, sessionId } = await payingCart()
          chargeTimesOut(paying.id, sessionId)
          await complete(paying.id)
          jest.restoreAllMocks()
          // Held: still taken after the failed completion.
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, debits: 400 }))

          await releaseHeldCartDebitsWorkflow(getContainer()).run({
            input: { cart_id: paying.id, payment_session_id: sessionId },
          })

          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 400, credits: 400, debits: 0 }))

        })

        it("never releases the order's parts on a late failure: the retry that placed it reused the held part, which is held no more", async () => {
          const { paying, sessionId } = await payingCart()
          chargeTimesOut(paying.id, sessionId)
          await complete(paying.id)
          jest.restoreAllMocks()

          const placed = await complete(paying.id)
          expect(placed.type).toEqual("order")
          await releaseHeldCartDebitsWorkflow(getContainer()).run({
            input: { cart_id: paying.id, payment_session_id: sessionId },
          })

          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, credits: 400, debits: 400 }))
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })

        // A charge that outlived the cart's lock: a retry placed the order meanwhile, and the old charge's undo then
        // asks to hold the cart's parts. They are the order's: nothing is held, and its final failure keeps them.
        it("holds nothing on a placed cart, so a late failure never releases the order's parts", async () => {
          const { paying } = await payingCart()
          expect((await complete(paying.id)).type).toEqual("order")

          const { result: held } = await holdCartDebitsWorkflow(getContainer()).run({
            input: { cart_id: paying.id, payment_session_id: "payses_late" },
          })
          await releaseHeldCartDebitsWorkflow(getContainer()).run({
            input: { cart_id: paying.id, payment_session_id: "payses_late" },
          })

          expect(held).toEqual([])
          expect(await accountOf()).toEqual(expect.objectContaining({ balance: 0, credits: 400, debits: 400 }))
          expect(await liveCartDebits(paying.id)).toHaveLength(1)
        })

        it("gives a held part back on its charge's final failure even after a retry with another part placed the cart; the order's part stays", async () => {
          const {
            data: { cart: own },
          } = await api.post(
            `/store/carts`,
            { region_id: region.id, sales_channel_id: salesChannel.id, items: [{ variant_id: cheapVariant.id, quantity: 1 }] },
            storeHeaders
          )
          const large = async () =>
            (await api.get(`/store/gift-cards/${largeGiftCard.code}?fields=*store_credit_account`, storeHeaders)).data.gift_card
              .store_credit_account
          const account = await large()
          // S1 timed out holding the card's part of 300 (the cart was different then), as the payment plugin's undo
          // leaves it.
          const [heldPart] = await getContainer()
            .resolve("store_credit")
            .debitAccounts([{ account_id: account.id, amount: 300, reference: "cart", reference_id: own.id, note: "Gift card usage" }])
          await getContainer().resolve("store_credit").holdCartDebits(own.id, "payses_s1")

          // S2: the card's part is now the cart's 400, which the held 300 doesn't match: a new debit, and the cart is placed.
          await api.post(`/store/carts/${own.id}/gift-cards`, { code: largeGiftCard.code }, storeHeaders)
          const collectionId = (await api.post(`/store/payment-collections`, { cart_id: own.id }, storeHeaders)).data.payment_collection.id
          await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_system_default" }, storeHeaders)
          expect((await complete(own.id)).type).toEqual("order")
          expect(await large()).toEqual(expect.objectContaining({ balance: 300, debits: 700 }))

          // S1's final failure: its 300 comes back; the order's 400 stays.
          await releaseHeldCartDebitsWorkflow(getContainer()).run({
            input: { cart_id: own.id, payment_session_id: "payses_s1" },
          })

          expect(await large()).toEqual(expect.objectContaining({ balance: 600, credits: 1000, debits: 400 }))
          expect((await liveCartDebits(own.id)).map((row) => row.id)).not.toContain(heldPart.id)
          expect(await liveCartDebits(own.id)).toHaveLength(1)
        })
      })

      it("should reject adding or removing a gift card on a completed cart", async () => {
        const {
          data: { cart: cartWithPaymentCollection },
        } = await api.get(
          `/store/carts/${cart.id}?fields=+payment_collection.id`,
          storeHeaders
        )

        await api.post(
          `/store/payment-collections/${cartWithPaymentCollection.payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        await api.post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)

        const { response: removeResponse } = await api
          .delete(`/store/carts/${cart.id}/gift-cards`, {
            data: { code: giftCard.code },
            ...storeHeaders,
          })
          .catch((err) => err)

        expect(removeResponse.status).toEqual(400)
        expect(removeResponse.data.message).toEqual(
          `Cart ${cart.id} is already completed.`
        )

        const { response: addResponse } = await api
          .post(
            `/store/carts/${cart.id}/gift-cards`,
            { code: largeGiftCard.code },
            storeHeaders
          )
          .catch((err) => err)

        expect(addResponse.status).toEqual(400)
        expect(addResponse.data.message).toEqual(
          `Cart ${cart.id} is already completed.`
        )

        const giftCardWithStoreCreditAccount = (
          await api.get(
            `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
            storeHeaders
          )
        ).data.gift_card

        expect(giftCardWithStoreCreditAccount.store_credit_account).toEqual(
          expect.objectContaining({ balance: 0, debits: 400 })
        )
      })

      it("should debit the gift card when it is removed while the cart is being completed", async () => {
        const {
          data: { cart: cartWithPaymentCollection },
        } = await api.get(
          `/store/carts/${cart.id}?fields=+payment_collection.id`,
          storeHeaders
        )

        await api.post(
          `/store/payment-collections/${cartWithPaymentCollection.payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        const [completeResponse] = await Promise.all([
          api
            .post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
            .catch((err) => err),
          api
            .delete(`/store/carts/${cart.id}/gift-cards`, {
              data: { code: giftCard.code },
              ...storeHeaders,
            })
            .catch((err) => err),
        ])

        const orderCreditLines =
          completeResponse.data?.order?.credit_lines ?? []
        const giftCardCreditTotal = orderCreditLines
          .filter((creditLine) => creditLine.reference_id === giftCard.id)
          .reduce((total, creditLine) => total + creditLine.amount, 0)

        const giftCardWithStoreCreditAccount = (
          await api.get(
            `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
            storeHeaders
          )
        ).data.gift_card

        expect(
          giftCardWithStoreCreditAccount.store_credit_account.debits
        ).toEqual(giftCardCreditTotal)
      })

      it("should use multiple gift cards on an order", async () => {
        const gc200 = (
          await api.post(
            `/admin/gift-cards`,
            {
              ...giftCardPayload,
              line_item_id: "lin_2",
              code: "GC200",
              value: 200,
            },
            adminHeaders
          )
        ).data.gift_card

        const gc300 = (
          await api.post(
            `/admin/gift-cards`,
            {
              ...giftCardPayload,
              line_item_id: "lin_1",
              code: "GC300",
              value: 300,
            },
            adminHeaders
          )
        ).data.gift_card

        const gc400 = (
          await api.post(
            `/admin/gift-cards`,
            {
              ...giftCardPayload,
              line_item_id: "lin_3",
              code: "GC400",
              value: 400,
            },
            adminHeaders
          )
        ).data.gift_card

        const paymentCollection = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: cart.id },
            storeHeaders
          )
        ).data.payment_collection

        await api.post(
          `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        // 1. `TEST1` GIFTCARD IS ALREADY APPLIED WITH VALUE 400

        // 2. APPLY `GC200` GIFTCARD WITH VALUE 200
        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: gc200.code },
          storeHeaders
        )

        // 3. APPLY `GC300` GIFTCARD PARTIALLY WITH VALUE 200 since total is 800
        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: gc300.code },
          storeHeaders
        )

        // 4. IGNORE `GC400` GIFTCARD WITH VALUE 400 SINCE THE ENTIRE TOTAL IS CREDITED FROM GIFTCARDS
        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: gc400.code },
          storeHeaders
        )

        // Pagly: store reads list gift card fields one by one; `*gift_cards`
        // would also select the card's note and origin.
        const {
          data: { order },
        } = await api.post(
          `/store/carts/${cart.id}/complete?fields=+credit_line_total,+gift_cards.id,+gift_cards.status,*gift_cards.store_credit_account`,
          {},
          storeHeaders
        )

        expect(order).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 800,
            credit_line_total: 800,
            gift_cards: [
              expect.objectContaining({
                id: giftCard.id,
                status: "redeemed",
                store_credit_account: expect.objectContaining({
                  balance: 0,
                  credits: 400,
                  debits: 400,
                }),
              }),
              expect.objectContaining({
                id: gc200.id,
                status: "redeemed",
                store_credit_account: expect.objectContaining({
                  balance: 0,
                  credits: 200,
                  debits: 200,
                }),
              }),
              expect.objectContaining({
                id: gc300.id,
                status: "redeemed",
                store_credit_account: expect.objectContaining({
                  balance: 100,
                  credits: 300,
                  debits: 200,
                }),
              }),
            ],
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "gift-card",
                reference_id: gc200.id,
              }),
              expect.objectContaining({
                amount: 200,
                reference: "gift-card",
                reference_id: gc300.id,
              }),
              expect.objectContaining({
                amount: 400,
                reference: "gift-card",
                reference_id: giftCard.id,
              }),
            ]),
          })
        )
      })

      it("should use a gift card across 2 orders correctly", async () => {
        const sharedGiftCard = (
          await api.post(
            `/admin/gift-cards`,
            {
              currency_code: "usd",
              value: 400,
              code: "SHARED-CARD",
              line_item_id: "lin_123",
            },
            adminHeaders
          )
        ).data.gift_card

        const cart1 = (
          await api.post(
            `/store/carts`,
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              items: [{ variant_id: veryCheapVariant.id, quantity: 1 }],
            },
            storeHeaders
          )
        ).data.cart

        const paymentCollection1 = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: cart1.id },
            storeHeaders
          )
        ).data.payment_collection

        await api.post(
          `/store/carts/${cart1.id}/gift-cards?fields=+credit_line_total`,
          { code: sharedGiftCard.code },
          storeHeaders
        )

        await api.post(
          `/store/payment-collections/${paymentCollection1.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        const {
          data: { order },
        } = await api.post(
          `/store/carts/${cart1.id}/complete`,
          {},
          storeHeaders
        )

        expect(order).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 200,
            credit_line_total: 200,
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "gift-card",
                reference_id: sharedGiftCard.id,
              }),
            ]),
          })
        )

        let giftCardWithStoreCreditAccount = (
          await api.get(
            `/store/gift-cards/${sharedGiftCard.code}?fields=*store_credit_account`,
            storeHeaders
          )
        ).data.gift_card

        expect(giftCardWithStoreCreditAccount).toEqual(
          expect.objectContaining({
            status: "redeemed",
            code: sharedGiftCard.code,
            value: 400,
            store_credit_account: expect.objectContaining({
              balance: 200,
              credits: 400,
              debits: 200,
            }),
          })
        )

        // create the second cart
        const cart2 = (
          await api.post(
            `/store/carts`,
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              items: [{ variant_id: veryCheapVariant.id, quantity: 1 }],
            },
            storeHeaders
          )
        ).data.cart

        await api.post(
          `/store/carts/${cart2.id}/gift-cards?fields=+credit_line_total`,
          { code: sharedGiftCard.code },
          storeHeaders
        )

        const paymentCollection2 = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: cart2.id },
            storeHeaders
          )
        ).data.payment_collection

        await api.post(
          `/store/payment-collections/${paymentCollection2.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        /** SUCCESSFULLY COMPLETE THE SECOND CART */

        const {
          data: { order: order2 },
        } = await api.post(
          `/store/carts/${cart2.id}/complete`,
          {},
          storeHeaders
        )

        expect(order2).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 200,
            credit_line_total: 200,
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "gift-card",
                reference_id: sharedGiftCard.id,
              }),
            ]),
          })
        )

        giftCardWithStoreCreditAccount = (
          await api.get(
            `/store/gift-cards/${sharedGiftCard.code}?fields=*store_credit_account`,
            storeHeaders
          )
        ).data.gift_card

        expect(giftCardWithStoreCreditAccount).toEqual(
          expect.objectContaining({
            status: "redeemed",
            code: sharedGiftCard.code,
            value: 400,
            store_credit_account: expect.objectContaining({
              balance: 0,
              credits: 400,
              debits: 400,
            }),
          })
        )

        const giftCardOrders = (
          await api.get(
            `/admin/gift-cards/${sharedGiftCard.id}/orders`,
            adminHeaders
          )
        ).data.orders

        expect(giftCardOrders).toHaveLength(2)
        expect(giftCardOrders).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: order.id }),
            expect.objectContaining({ id: order2.id }),
          ])
        )

        // create the third cart
        const cart3 = (
          await api.post(
            `/store/carts`,
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              items: [{ variant_id: veryCheapVariant.id, quantity: 1 }],
            },
            storeHeaders
          )
        ).data.cart

        // when we try to use a gift card which balance is fully used, it should throw an error
        const { response } = await api
          .post(
            `/store/carts/${cart3.id}/gift-cards?fields=+credit_line_total`,
            { code: sharedGiftCard.code },
            storeHeaders
          )
          .catch((err) => err)

        expect(response.status).toEqual(400)
        expect(response.data.message).toEqual(
          `Gift card (${sharedGiftCard.code}) has no balance`
        )
      })

      it("should throw insufficient funds error when the gift card has insufficient funds", async () => {
        const {
          data: { cart: updatedCart },
        } = await api.post(
          `/store/carts/${cart.id}/line-items?fields=+credit_line_total,+gift_cards.id,+gift_cards.code,+payment_collection.id`,
          { quantity: 5, variant_id: cheapVariant.id },
          storeHeaders
        )

        await api.post(
          `/store/payment-collections/${updatedCart.payment_collection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        const {
          data: { cart: newCart },
        } = await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            items: [{ variant_id: expensiveVariant.id, quantity: 1 }],
          },
          storeHeaders
        )

        const {
          data: { payment_collection: newPaymentCollection },
        } = await api.post(
          `/store/payment-collections`,
          { cart_id: newCart.id },
          storeHeaders
        )

        await api.post(
          `/store/carts/${newCart.id}/gift-cards`,
          { code: giftCard.code },
          storeHeaders
        )

        await api.post(
          `/store/payment-collections/${newPaymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        await api.post(
          `/store/carts/${updatedCart.id}/complete`,
          {},
          storeHeaders
        )

        const { response } = await api
          .post(`/store/carts/${newCart.id}/complete`, {}, storeHeaders)
          .catch((err) => err)

        expect(response.data).toEqual(
          expect.objectContaining({
            message: "Insufficient balance",
          })
        )

        const {
          data: {
            store_credit_accounts: [storeCreditAccount],
          },
        } = await api.get(
          `/admin/store-credit-accounts?customer_id=${cart.customer_id}&currency_code=usd`,
          adminHeaders
        )

        expect(storeCreditAccount).toEqual(
          expect.objectContaining({
            balance: 0,
            credits: 400,
            debits: 400,
          })
        )
      })
    })

    describe("POST /store/carts/:id/gift-cards", () => {
      it("should throw error when adding a gift card that does not exist", async () => {
        const { response } = await api
          .post(
            `/store/carts/${cart.id}/gift-cards?fields=+credit_line_total`,
            { code: "does-not-exist" },
            storeHeaders
          )
          .catch((err) => err)

        expect(response.data.message).toEqual(
          "Gift card (does-not-exist) not found"
        )
      })
    })

    describe("with authenticated customer", () => {
      let storeHeadersWithAuth
      let paymentCollection

      beforeEach(async () => {
        const publishableKey = await generatePublishableKey(getContainer())
        const newStoreHeaders = generateStoreHeaders({ publishableKey })

        const user = await createAuthenticatedCustomer(api, newStoreHeaders, {
          email: "main@customer.com",
        })

        storeHeadersWithAuth = {
          ...newStoreHeaders,
          headers: {
            ...newStoreHeaders.headers,
            Authorization: `Bearer ${user.jwt}`,
          },
        }
        customer = user.customer

        const {
          data: { cart: cartWithAuthCustomer },
        } = await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            items: [{ variant_id: expensiveVariant.id, quantity: 1 }],
          },
          storeHeadersWithAuth
        )

        paymentCollection = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: cartWithAuthCustomer.id },
            storeHeadersWithAuth
          )
        ).data.payment_collection

        cart = cartWithAuthCustomer
      })

      it.todo(
        "should not allow unregistered customers to add store credits to a cart"
      )

      it.todo(
        "should throw if adding more credit to the cart than the store account has balance"
      )

      it.todo("should complete cart with store credit and gift card added")

      it("should successfully add a store credits with an amount to a cart", async () => {
        const redeemedGiftCard = (
          await api.get(
            `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
            storeHeadersWithAuth
          )
        ).data.gift_card

        // gift cards anonymous account
        expect(redeemedGiftCard).toEqual(
          expect.objectContaining({
            status: "redeemed",
            code: "TEST1",
            value: 400,
            store_credit_account: expect.objectContaining({
              balance: 400,
              credits: 400,
              debits: 0,
            }),
          })
        )

        await api.post(
          `/store/store-credit-accounts/claim`,
          { code: redeemedGiftCard.store_credit_account.code },
          storeHeadersWithAuth
        )

        let customerAccount = (
          await api.get(
            `/admin/store-credit-accounts?customer_id=${customer.id}&currency_code=${giftCard.currency_code}`,
            adminHeaders
          )
        ).data.store_credit_accounts[0]

        expect(customerAccount).toEqual(
          expect.objectContaining({
            currency_code: giftCard.currency_code,
            customer_id: customer.id,
            balance: 400,
            credits: 400,
            debits: 0,
          })
        )

        let {
          data: { cart: cartWithStoreCredits },
        } = await api.post(
          `/store/carts/${cart.id}/store-credits?fields=+credit_line_total`,
          { amount: 200 },
          storeHeadersWithAuth
        )

        expect(cartWithStoreCredits).toEqual(
          expect.objectContaining({
            total: 600,
            original_total: 800,
            credit_line_total: 200,
            gift_cards: [],
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "store-credit",
                reference_id: expect.any(String),
              }),
            ]),
          })
        )

        cartWithStoreCredits = (
          await api.post(
            `/store/carts/${cart.id}/store-credits?fields=+credit_line_total`,
            { amount: 300 },
            storeHeadersWithAuth
          )
        ).data.cart

        // OLD CREDIT LINES ARE REMOVED

        expect(cartWithStoreCredits).toEqual(
          expect.objectContaining({
            total: 500,
            original_total: 800,
            credit_line_total: 300,
            gift_cards: [],
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 300,
                reference: "store-credit",
                reference_id: expect.any(String),
              }),
            ]),
          })
        )

        customerAccount = (
          await api.get(
            `/admin/store-credit-accounts?customer_id=${customer.id}&currency_code=${giftCard.currency_code}`,
            adminHeaders
          )
        ).data.store_credit_accounts[0]

        expect(customerAccount).toEqual(
          expect.objectContaining({
            balance: 400,
            credits: 400, // nothing is debited from the customer account until the cart is completed
            debits: 0,
          })
        )
      })

      it.todo(
        "should only use credit first order if store credits are added to two carts active at the same time"
      )

      it("should throw if adding more credit than the account has balance", async () => {
        const customerAccount = (
          await api.post(
            `/admin/store-credit-accounts`,
            { currency_code: giftCard.currency_code, customer_id: customer.id },
            adminHeaders
          )
        ).data.store_credit_account

        await api.post(
          `/admin/store-credit-accounts/${customerAccount.id}/credit`,
          { amount: 150, note: "Crediting customers account" },
          adminHeaders
        )

        const { response } = await api
          .post(
            `/store/carts/${cart.id}/store-credits`,
            { amount: 700 },
            storeHeadersWithAuth
          )
          .catch((err) => err)

        expect(response.data.message).toEqual(
          "Amount is greater than the store credit account balance"
        )
      })

      it("should remove the store credits from the cart when the amount is 0", async () => {
        const customerAccount = (
          await api.post(
            `/admin/store-credit-accounts`,
            { currency_code: giftCard.currency_code, customer_id: customer.id },
            adminHeaders
          )
        ).data.store_credit_account

        await api.post(
          `/admin/store-credit-accounts/${customerAccount.id}/credit`,
          { amount: 150, note: "Crediting customers account" },
          adminHeaders
        )

        await api.post(
          `/store/carts/${cart.id}/store-credits`,
          { amount: 100 },
          storeHeadersWithAuth
        )

        const {
          data: { cart: cartWithoutStoreCredits },
        } = await api.post(
          `/store/carts/${cart.id}/store-credits?fields=+credit_line_total`,
          { amount: 0 },
          storeHeadersWithAuth
        )

        expect(cartWithoutStoreCredits).toEqual(
          expect.objectContaining({
            total: 800,
            original_total: 800,
            credit_line_total: 0,
            credit_lines: [],
          })
        )
      })

      it("should handle adding more credit than the total is properly", async () => {
        const customerAccount = (
          await api.post(
            `/admin/store-credit-accounts`,
            {
              currency_code: giftCard.currency_code,
              customer_id: customer.id,
            },
            adminHeaders
          )
        ).data.store_credit_account

        await api.post(
          `/admin/store-credit-accounts/${customerAccount.id}/credit`,
          { amount: 1000, note: "Crediting customers account" },
          adminHeaders
        )

        await api
          .post(
            `/store/carts/${cart.id}/store-credits`,
            { amount: 900 }, // --> CREDIT MORE THAN THE CART TOTAL IS
            storeHeadersWithAuth
          )
          .catch((err) => err)

        await api.post(
          `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeadersWithAuth
        )

        const {
          data: { order },
        } = await api.post(
          `/store/carts/${cart.id}/complete?fields=*credit_lines,+credit_line_total`,
          {},
          storeHeadersWithAuth
        )

        expect(order).toEqual(
          expect.objectContaining({
            total: 0,
            original_total: 800,
            credit_line_total: 800,
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 800,
                reference: "store-credit",
                reference_id: customerAccount.id,
              }),
            ]),
          })
        )

        const accountAfterOrder = (
          await api.get(
            `/store/store-credit-accounts/${customerAccount.id}`,
            storeHeadersWithAuth
          )
        ).data.store_credit_account

        expect(accountAfterOrder).toEqual(
          expect.objectContaining({
            balance: 200,
            credits: 1000,
            debits: 800,
          })
        )
      })

      it("should use store credits to purchase 2 orders", async () => {
        const redeemedGiftCard = (
          await api.get(
            `/store/gift-cards/${giftCard.code}?fields=*store_credit_account`,
            storeHeadersWithAuth
          )
        ).data.gift_card

        await api.post(
          `/store/store-credit-accounts/claim`,
          { code: redeemedGiftCard.store_credit_account.code },
          storeHeadersWithAuth
        )

        let customerAccount = (
          await api.get(
            `/admin/store-credit-accounts?customer_id=${customer.id}&currency_code=${giftCard.currency_code}`,
            adminHeaders
          )
        ).data.store_credit_accounts[0]

        expect(customerAccount).toEqual(
          expect.objectContaining({
            currency_code: giftCard.currency_code,
            customer_id: customer.id,
            balance: 400,
            credits: 400,
            debits: 0,
          })
        )

        const {
          data: { cart: cartWithStoreCredits },
        } = await api.post(
          `/store/carts/${cart.id}/store-credits?fields=+credit_line_total`,
          { amount: 200 },
          storeHeadersWithAuth
        )

        expect(cartWithStoreCredits).toEqual(
          expect.objectContaining({
            total: 600,
            original_total: 800,
            credit_line_total: 200,
            gift_cards: [],
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "store-credit",
                reference_id: customerAccount.id,
              }),
            ]),
          })
        )

        await api.post(
          `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeadersWithAuth
        )

        const {
          data: { order },
        } = await api.post(
          `/store/carts/${cartWithStoreCredits.id}/complete`,
          {},
          storeHeadersWithAuth
        )

        expect(order).toEqual(
          expect.objectContaining({
            total: 600,
            original_total: 800,
            credit_line_total: 200,
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "store-credit",
                reference_id: customerAccount.id,
              }),
            ]),
          })
        )

        customerAccount = (
          await api.get(
            `/store/store-credit-accounts/${customerAccount.id}`,
            storeHeadersWithAuth
          )
        ).data.store_credit_account

        expect(customerAccount).toEqual(
          expect.objectContaining({
            balance: 200,
            credits: 400,
            debits: 200,
          })
        )

        const {
          data: { cart: secondCartWithAuthCustomer },
        } = await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            items: [{ variant_id: expensiveVariant.id, quantity: 1 }],
          },
          storeHeadersWithAuth
        )

        // use the rest of store credits
        await api.post(
          `/store/carts/${secondCartWithAuthCustomer.id}/store-credits?fields=+credit_line_total`,
          { amount: 200 },
          storeHeadersWithAuth
        )

        paymentCollection = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: secondCartWithAuthCustomer.id },
            storeHeadersWithAuth
          )
        ).data.payment_collection

        await api.post(
          `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeadersWithAuth
        )

        const {
          data: { order: secondOrder },
        } = await api.post(
          `/store/carts/${secondCartWithAuthCustomer.id}/complete`,
          {},
          storeHeadersWithAuth
        )

        expect(secondOrder).toEqual(
          expect.objectContaining({
            total: 600,
            original_total: 800,
            credit_line_total: 200,
            credit_lines: expect.arrayContaining([
              expect.objectContaining({
                amount: 200,
                reference: "store-credit",
                reference_id: customerAccount.id,
              }),
            ]),
          })
        )

        customerAccount = (
          await api.get(
            `/store/store-credit-accounts/${customerAccount.id}`,
            storeHeadersWithAuth
          )
        ).data.store_credit_account

        expect(customerAccount).toEqual(
          expect.objectContaining({
            balance: 0, // rest of the credit is used and balance is 0
            credits: 400,
            debits: 400,
          })
        )
      })
    })

    describe("POST /store/carts/:id/taxes", () => {
      it("should not generate tax lines for gift card product items (is_giftcard=true)", async () => {
        const taxService = getContainer().resolve(Modules.TAX)
        await taxService.createTaxRegions([
          {
            country_code: "US",
            provider_id: "tp_system",
            default_tax_rate: {
              name: "US Default Rate",
              rate: 10,
              code: "US_RATE",
            },
          },
        ])

        const taxRegion = (
          await api.post(
            "/admin/regions",
            {
              payment_providers: ["pp_system_default"],
              name: "us-tax-region",
              currency_code: "usd",
              countries: ["us"],
            },
            adminHeaders
          )
        ).data.region

        const giftCardProduct = (
          await api.post(
            `/admin/products`,
            {
              title: "Gift Card Product",
              status: ProductStatus.PUBLISHED,
              is_giftcard: true,
              options: [{ title: "Denomination", values: ["10"] }],
              variants: [
                {
                  title: "10",
                  manage_inventory: false,
                  options: { Denomination: "10" },
                  prices: [{ amount: 1000, currency_code: "usd" }],
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        const taxCart = (
          await api.post(
            `/store/carts`,
            {
              region_id: taxRegion.id,
              sales_channel_id: salesChannel.id,
              shipping_address: { country_code: "us" },
              items: [
                { variant_id: expensiveVariant.id, quantity: 1 },
                { variant_id: giftCardProduct.variants[0].id, quantity: 1 },
              ],
            },
            storeHeaders
          )
        ).data.cart

        const { data } = await api.post(
          `/store/carts/${taxCart.id}/taxes`,
          {},
          storeHeaders
        )

        expect(data.cart.items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              is_giftcard: false,
              tax_lines: expect.arrayContaining([
                expect.objectContaining({ rate: expect.any(Number) }),
              ]),
            }),
            expect.objectContaining({
              is_giftcard: true,
              tax_lines: [],
            }),
          ])
        )
      })
    })
  },
})
