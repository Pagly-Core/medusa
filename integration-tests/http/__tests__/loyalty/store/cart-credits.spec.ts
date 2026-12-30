import { releaseHeldCartDebitsWorkflow } from "@medusajs/loyalty-plugin/workflows"
import { Modules, ProductStatus } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { createAuthenticatedCustomer } from "../../../../modules/helpers/create-authenticated-customer"

jest.setTimeout(60 * 1000)

// Pagly: a cart's gift card and store credit lines follow the cart and the
// balances behind them, so a changed cart never owes less than zero and
// checkout never debits more than an account holds.
const CART_FIELDS =
  "?fields=+credit_line_total,+gift_cards.id,+gift_cards.code"

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, api, getContainer, dbUtils }) => {
    let storeHeaders
    let ownerHeaders
    let strangerHeaders
    let owner
    let region
    let salesChannel
    let expensiveVariant
    let cheapVariant
    let ownerAccount

    beforeAll(async () => {
      await createAdminUser(dbConnection, adminHeaders, getContainer())
      const publishableKey = await generatePublishableKey(getContainer())
      storeHeaders = generateStoreHeaders({ publishableKey })

      const product = (
        await api.post(
          `/admin/products`,
          {
            title: "Cart credits product",
            status: ProductStatus.PUBLISHED,
            options: [{ title: "size", values: ["large", "small"] }],
            variants: [
              {
                title: "expensive",
                manage_inventory: false,
                options: { size: "large" },
                prices: [{ amount: 800, currency_code: "usd" }],
              },
              {
                title: "cheap",
                manage_inventory: false,
                options: { size: "small" },
                prices: [{ amount: 400, currency_code: "usd" }],
              },
            ],
          },
          adminHeaders
        )
      ).data.product

      expensiveVariant = product.variants.find((v) => v.title === "expensive")
      cheapVariant = product.variants.find((v) => v.title === "cheap")

      salesChannel = (
        await api.post(
          `/admin/sales-channels`,
          { name: "cart-credits-channel" },
          adminHeaders
        )
      ).data.sales_channel

      region = (
        await api.post(
          "/admin/regions",
          {
            payment_providers: ["pp_system_default"],
            name: "cart-credits-region",
            currency_code: "usd",
          },
          adminHeaders
        )
      ).data.region

      const ownerUser = await createAuthenticatedCustomer(api, storeHeaders, {
        email: "owner@customer.com",
      })
      owner = ownerUser.customer
      ownerHeaders = {
        headers: {
          ...storeHeaders.headers,
          Authorization: `Bearer ${ownerUser.jwt}`,
        },
      }

      const strangerUser = await createAuthenticatedCustomer(
        api,
        storeHeaders,
        { email: "stranger@customer.com" }
      )
      strangerHeaders = {
        headers: {
          ...storeHeaders.headers,
          Authorization: `Bearer ${strangerUser.jwt}`,
        },
      }

      ownerAccount = (
        await api.post(
          `/admin/store-credit-accounts`,
          { customer_id: owner.id, currency_code: "usd" },
          adminHeaders
        )
      ).data.store_credit_account

      await api.post(
        `/admin/store-credit-accounts/${ownerAccount.id}/credit`,
        { amount: 1000 },
        adminHeaders
      )

      await dbUtils.snapshot()
    })

    const createCart = async (headers, items) =>
      (
        await api.post(
          `/store/carts`,
          { region_id: region.id, sales_channel_id: salesChannel.id, items },
          headers
        )
      ).data.cart

    const getCart = async (cartId, headers) =>
      (await api.get(`/store/carts/${cartId}${CART_FIELDS}`, headers)).data
        .cart

    const createGiftCard = async (code, value) =>
      (
        await api.post(
          `/admin/gift-cards`,
          { currency_code: "usd", value, code },
          adminHeaders
        )
      ).data.gift_card

    const giftCardAccountId = async (giftCardId) =>
      (
        await api.get(
          `/admin/gift-cards/${giftCardId}?fields=*store_credit_account`,
          adminHeaders
        )
      ).data.gift_card.store_credit_account.id

    const debit = (accountId, amount) =>
      api.post(
        `/admin/store-credit-accounts/${accountId}/debit`,
        { amount },
        adminHeaders
      )

    const linesFor = (cart, reference) =>
      cart.credit_lines.filter((line) => line.reference === reference)

    describe("refreshing gift card lines", () => {
      it("drops a gift card with no balance left instead of refusing the cart change", async () => {
        const cart = await createCart(storeHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])
        const giftCard = await createGiftCard("EMPTY-0001", 400)

        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: giftCard.code },
          storeHeaders
        )
        await debit(await giftCardAccountId(giftCard.id), 400)

        const response = await api
          .post(
            `/store/carts/${cart.id}/line-items${CART_FIELDS}`,
            { variant_id: cheapVariant.id, quantity: 1 },
            storeHeaders
          )
          .catch((e) => e.response)

        expect(response.status).toBe(200)
        expect(response.data.cart).toEqual(
          expect.objectContaining({
            total: 1200,
            credit_line_total: 0,
            gift_cards: [],
            credit_lines: [],
          })
        )
      })

      it("keeps the cards that still hold a balance next to a dropped one", async () => {
        const cart = await createCart(storeHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])
        const emptied = await createGiftCard("EMPTY-0002", 300)
        const kept = await createGiftCard("KEPT-0002", 300)

        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: emptied.code },
          storeHeaders
        )
        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: kept.code },
          storeHeaders
        )
        await debit(await giftCardAccountId(emptied.id), 300)

        await api.post(
          `/store/carts/${cart.id}/line-items`,
          { variant_id: cheapVariant.id, quantity: 1 },
          storeHeaders
        )

        const refreshed = await getCart(cart.id, storeHeaders)
        expect(refreshed.gift_cards).toEqual([
          expect.objectContaining({ id: kept.id }),
        ])
        expect(refreshed.credit_lines).toEqual([
          expect.objectContaining({
            reference: "gift-card",
            reference_id: kept.id,
            amount: 300,
          }),
        ])
        expect(refreshed.total).toBe(900)
      })

      it("names the card on its credit line with the code's last four characters", async () => {
        const cart = await createCart(storeHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])
        const giftCard = await createGiftCard("GIFT-AAAA-BBBB-CCCC-7KQ2", 200)

        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: giftCard.code },
          storeHeaders
        )

        const withCard = await getCart(cart.id, storeHeaders)
        expect(linesFor(withCard, "gift-card")).toEqual([
          expect.objectContaining({
            amount: 200,
            metadata: expect.objectContaining({ code_last4: "7KQ2" }),
          }),
        ])

        // and keeps it when a cart change rebuilds the line
        await api.post(
          `/store/carts/${cart.id}/line-items`,
          { variant_id: cheapVariant.id, quantity: 1 },
          storeHeaders
        )

        const refreshed = await getCart(cart.id, storeHeaders)
        expect(linesFor(refreshed, "gift-card")).toEqual([
          expect.objectContaining({
            metadata: expect.objectContaining({ code_last4: "7KQ2" }),
          }),
        ])
      })
    })

    describe("refreshing store credit lines", () => {
      it("caps a store credit line to what the cart still owes when the cart shrinks", async () => {
        const cart = await createCart(ownerHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
          { variant_id: cheapVariant.id, quantity: 1 },
        ])

        await api.post(
          `/store/carts/${cart.id}/store-credits`,
          { amount: 1000 },
          ownerHeaders
        )

        const expensiveItem = cart.items.find(
          (item) => item.variant_id === expensiveVariant.id
        )
        await api.delete(
          `/store/carts/${cart.id}/line-items/${expensiveItem.id}`,
          ownerHeaders
        )

        const refreshed = await getCart(cart.id, ownerHeaders)
        expect(linesFor(refreshed, "store-credit")).toEqual([
          expect.objectContaining({
            amount: 400,
            reference_id: ownerAccount.id,
          }),
        ])
        expect(refreshed.total).toBe(0)
      })

      it("caps a store credit line to the balance left when the account was spent elsewhere", async () => {
        const cart = await createCart(ownerHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])

        await api.post(
          `/store/carts/${cart.id}/store-credits`,
          { amount: 500 },
          ownerHeaders
        )
        await debit(ownerAccount.id, 700)

        await api.post(
          `/store/carts/${cart.id}/line-items`,
          { variant_id: cheapVariant.id, quantity: 1 },
          ownerHeaders
        )

        const refreshed = await getCart(cart.id, ownerHeaders)
        expect(linesFor(refreshed, "store-credit")).toEqual([
          expect.objectContaining({ amount: 300 }),
        ])
        expect(refreshed.total).toBe(900)
      })

      it("drops a store credit line when the account has nothing left", async () => {
        const cart = await createCart(ownerHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])

        await api.post(
          `/store/carts/${cart.id}/store-credits`,
          { amount: 500 },
          ownerHeaders
        )
        await debit(ownerAccount.id, 1000)

        const response = await api
          .post(
            `/store/carts/${cart.id}/line-items`,
            { variant_id: cheapVariant.id, quantity: 1 },
            ownerHeaders
          )
          .catch((e) => e.response)

        expect(response.status).toBe(200)

        const refreshed = await getCart(cart.id, ownerHeaders)
        expect(linesFor(refreshed, "store-credit")).toEqual([])
        expect(refreshed.total).toBe(1200)
      })

      it("fills what store credit leaves with gift cards, never below zero", async () => {
        const cart = await createCart(ownerHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
          { variant_id: cheapVariant.id, quantity: 1 },
        ])
        const giftCard = await createGiftCard("FILL-0001", 500)

        await api.post(
          `/store/carts/${cart.id}/store-credits`,
          { amount: 900 },
          ownerHeaders
        )
        await api.post(
          `/store/carts/${cart.id}/gift-cards`,
          { code: giftCard.code },
          ownerHeaders
        )

        const expensiveItem = cart.items.find(
          (item) => item.variant_id === expensiveVariant.id
        )
        await api.delete(
          `/store/carts/${cart.id}/line-items/${expensiveItem.id}`,
          ownerHeaders
        )

        const refreshed = await getCart(cart.id, ownerHeaders)
        expect(linesFor(refreshed, "store-credit")).toEqual([
          expect.objectContaining({ amount: 400 }),
        ])
        expect(linesFor(refreshed, "gift-card")).toEqual([])
        expect(refreshed.total).toBe(0)
      })
    })

    describe("POST /store/carts/:id/store-credits", () => {
      it("refuses a signed-in customer who does not own the cart", async () => {
        const cart = await createCart(ownerHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])

        const response = await api
          .post(
            `/store/carts/${cart.id}/store-credits`,
            { amount: 500 },
            strangerHeaders
          )
          .catch((e) => e.response)

        expect(response.status).toBe(403)

        const untouched = await getCart(cart.id, ownerHeaders)
        expect(linesFor(untouched, "store-credit")).toEqual([])
        expect(untouched.total).toBe(800)
      })

      it("lets the owner apply and remove their store credit", async () => {
        const cart = await createCart(ownerHeaders, [
          { variant_id: expensiveVariant.id, quantity: 1 },
        ])

        const applied = (
          await api.post(
            `/store/carts/${cart.id}/store-credits`,
            { amount: 500 },
            ownerHeaders
          )
        ).data.cart
        expect(applied.total).toBe(300)

        const removed = (
          await api.post(
            `/store/carts/${cart.id}/store-credits`,
            { amount: 0 },
            ownerHeaders
          )
        ).data.cart
        expect(removed.total).toBe(800)
      })

      const use = (cartId, body) =>
        api
          .post(`/store/carts/${cartId}/store-credits`, body, ownerHeaders)
          .then(
            () => ({ status: 200 }),
            (e) => ({
              status: e.response.status,
              message: e.response.data.message,
            })
          )
      const used = async (cartId) => {
        const cart = await getCart(cartId, ownerHeaders)
        return {
          total: cart.total,
          lines: linesFor(cart, "store-credit").map((line) => line.amount),
        }
      }
      const cartOf = async (variant = expensiveVariant) =>
        (
          await createCart(ownerHeaders, [
            { variant_id: variant.id, quantity: 1 },
          ])
        ).id

      // F-1702: what the cart had on counted as already paid, so asking again
      // took the new amount from what was left.
      it("leaves the same store credit on when it is asked for again", async () => {
        const id = await cartOf()

        for (let time = 0; time < 3; time++) {
          expect(await use(id, { amount: 500 })).toEqual({ status: 200 })
          expect(await used(id)).toEqual({ total: 300, lines: [500] })
        }
      })

      it("leaves it on once when it is asked for twice at the same moment", async () => {
        const id = await cartOf()

        const answers = await Promise.all([
          use(id, { amount: 500 }),
          use(id, { amount: 500 }),
        ])

        expect(answers).toEqual([{ status: 200 }, { status: 200 }])
        expect(await used(id)).toEqual({ total: 300, lines: [500] })
      })

      it("raises it up to what the cart owes, lowers it, and takes all there is when no amount is given", async () => {
        const id = await cartOf()

        await use(id, { amount: 500 })
        await use(id, { amount: 1000 })
        expect(await used(id)).toEqual({ total: 0, lines: [800] })

        await use(id, { amount: 200 })
        expect(await used(id)).toEqual({ total: 600, lines: [200] })

        for (let time = 0; time < 2; time++) {
          await use(id, {})
          expect(await used(id)).toEqual({ total: 0, lines: [800] })
        }
      })

      it("covers what the cart owes again once its discount ends", async () => {
        const promotion = (
          await api.post(
            `/admin/promotions`,
            {
              code: "HALF-OFF",
              type: "standard",
              status: "active",
              application_method: {
                type: "percentage",
                target_type: "order",
                value: 50,
                currency_code: "usd",
              },
            },
            adminHeaders
          )
        ).data.promotion
        const id = await cartOf()
        await api.post(
          `/store/carts/${id}/promotions`,
          { promo_codes: [promotion.code] },
          ownerHeaders
        )
        await use(id, { amount: 300 })
        expect(await used(id)).toEqual({ total: 100, lines: [300] })
        await api.delete(`/store/carts/${id}/promotions`, {
          ...ownerHeaders,
          data: { promo_codes: [promotion.code] },
        })

        await use(id, { amount: 1000 })

        expect(await used(id)).toEqual({ total: 0, lines: [800] })
      })

      // F-1166: the part a charge with no final answer holds is out of the
      // account's balance, and the balance alone was looked at.
      describe("while a charge with no final answer holds the cart's part", () => {
        const ledger = async (cartId) => {
          const { rows } = await dbConnection.raw(
            `select amount, metadata from store_credit_account_transaction
               where reference = 'cart' and reference_id = ? and type = 'debit' and deleted_at is null
               order by created_at`,
            [cartId]
          )
          const account = (
            await api.get(
              `/admin/store-credit-accounts/${ownerAccount.id}?fields=id,balance`,
              adminHeaders
            )
          ).data.store_credit_account
          return {
            balance: account.balance,
            debits: rows.map((row) => ({
              amount: Number(row.amount),
              held: !!row.metadata?.held_for_payment_session,
            })),
          }
        }
        const pay = async (cartId) => {
          const collection = (
            await api.post(
              `/store/payment-collections`,
              { cart_id: cartId },
              ownerHeaders
            )
          ).data.payment_collection
          return (
            await api.post(
              `/store/payment-collections/${collection.id}/payment-sessions`,
              { provider_id: "pp_system_default" },
              ownerHeaders
            )
          ).data.payment_collection.payment_sessions[0].id
        }
        const complete = (cartId) =>
          api.post(`/store/carts/${cartId}/complete`, {}, ownerHeaders).then(
            (response) => response.data.type,
            (e) => e.response.data.type
          )
        /** The charge's final failure, as the payment plugin tells of it. */
        const chargeFails = (cartId, sessionId) =>
          releaseHeldCartDebitsWorkflow(getContainer()).run({
            input: { cart_id: cartId, payment_session_id: sessionId },
          })

        /** A cart of 800 with all the 500 the customer has on it, left at a charge that never answered. */
        const leftAtTheCharge = async () => {
          await debit(ownerAccount.id, 500)
          const id = await cartOf()
          await use(id, { amount: 500 })
          const sessionId = await pay(id)
          jest
            .spyOn(
              getContainer().resolve(Modules.PAYMENT),
              "authorizePaymentSession"
            )
            .mockImplementationOnce(async () => {
              await getContainer()
                .resolve("store_credit")
                .holdCartDebits(id, sessionId)
              throw new Error("Timed out waiting for the provider")
            })
          expect(await complete(id)).not.toBe("order")
          jest.restoreAllMocks()
          expect(await ledger(id)).toEqual({
            balance: 0,
            debits: [{ amount: 500, held: true }],
          })
          return { id, sessionId }
        }

        afterEach(() => jest.restoreAllMocks())

        it("takes the credit off the cart, and the held part waits for its charge", async () => {
          const { id, sessionId } = await leftAtTheCharge()

          expect(await use(id, { amount: 0 })).toEqual({ status: 200 })

          expect(await used(id)).toEqual({ total: 800, lines: [] })
          expect(await ledger(id)).toEqual({
            balance: 0,
            debits: [{ amount: 500, held: true }],
          })

          await chargeFails(id, sessionId)
          expect(await ledger(id)).toEqual({ balance: 500, debits: [] })
        })

        it("never leaves it on the order that was paid without it", async () => {
          const { id, sessionId } = await leftAtTheCharge()
          expect(await use(id, { amount: 0 })).toEqual({ status: 200 })
          await pay(id)

          expect(await complete(id)).toBe("order")
          await chargeFails(id, sessionId)

          expect(await ledger(id)).toEqual({ balance: 500, debits: [] })
        })

        it("puts it back on as often as it is asked for, and the order takes the held part once", async () => {
          const { id, sessionId } = await leftAtTheCharge()

          expect(await use(id, { amount: 0 })).toEqual({ status: 200 })
          for (const body of [{ amount: 500 }, { amount: 500 }, {}]) {
            expect(await use(id, body)).toEqual({ status: 200 })
            expect(await used(id)).toEqual({ total: 300, lines: [500] })
          }
          await pay(id)
          expect(await complete(id)).toBe("order")

          await chargeFails(id, sessionId)
          expect(await ledger(id)).toEqual({
            balance: 0,
            debits: [{ amount: 500, held: false }],
          })
        })

        it("takes it off once when it is asked twice at the same moment", async () => {
          const { id } = await leftAtTheCharge()

          const answers = await Promise.all([
            use(id, { amount: 0 }),
            use(id, { amount: 0 }),
          ])

          expect(answers).toEqual([{ status: 200 }, { status: 200 }])
          expect(await used(id)).toEqual({ total: 800, lines: [] })
          expect(await ledger(id)).toEqual({
            balance: 0,
            debits: [{ amount: 500, held: true }],
          })
        })

        it("refuses a part of it, which the order could not be placed with, and leaves the cart as it was", async () => {
          const { id } = await leftAtTheCharge()

          expect(await use(id, { amount: 200 })).toMatchObject({ status: 400 })
          expect(await used(id)).toEqual({ total: 300, lines: [500] })
        })

        it("uses new credit beside it, up to what is free", async () => {
          const { id, sessionId } = await leftAtTheCharge()
          await api.post(
            `/admin/store-credit-accounts/${ownerAccount.id}/credit`,
            { amount: 100 },
            adminHeaders
          )

          expect(await use(id, { amount: 600 })).toMatchObject({ status: 400 })
          expect(await use(id, { amount: 100 })).toEqual({ status: 200 })
          expect(await used(id)).toEqual({ total: 700, lines: [100] })
          await pay(id)
          expect(await complete(id)).toBe("order")
          expect(await ledger(id)).toEqual({
            balance: 0,
            debits: [
              { amount: 500, held: true },
              { amount: 100, held: false },
            ],
          })

          await chargeFails(id, sessionId)
          expect(await ledger(id)).toEqual({
            balance: 500,
            debits: [{ amount: 100, held: false }],
          })
        })

        it("still says there is no balance to another cart of theirs", async () => {
          await leftAtTheCharge()
          const other = await cartOf(cheapVariant)

          expect(await use(other, { amount: 100 })).toEqual({
            status: 400,
            message: "Store credit account has no balance",
          })
          expect(await use(other, { amount: 0 })).toEqual({ status: 200 })
        })
      })
    })
  },
})
