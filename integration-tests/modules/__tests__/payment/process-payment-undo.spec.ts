import { processPaymentWorkflow } from "@medusajs/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ICartModuleService,
  IOrderModuleService,
  IPaymentModuleService,
} from "@medusajs/types"
import {
  ContainerRegistrationKeys,
  Modules,
  PaymentActions,
} from "@medusajs/utils"

jest.setTimeout(100000)

/**
 * What a provider's event says happened did happen: when a later step of its
 * processing fails, the payment and its record on the order stay.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ getContainer }) => {
    describe("processPaymentWorkflow: a later step fails", () => {
      let container
      let payments: IPaymentModuleService
      let orders: IOrderModuleService
      let cancel: jest.SpyInstance

      beforeAll(() => {
        container = getContainer()
        payments = container.resolve(Modules.PAYMENT)
        orders = container.resolve(Modules.ORDER)
      })

      beforeEach(() => {
        cancel = jest.spyOn(payments, "cancelPayment")
      })

      afterEach(() => {
        jest.restoreAllMocks()
      })

      const link = (data: Record<string, unknown>) =>
        container.resolve(ContainerRegistrationKeys.LINK).create(data)

      const createSession = async () => {
        const [collection] = await payments.createPaymentCollections([
          { currency_code: "usd", amount: 100 },
        ])
        const session = await payments.createPaymentSession(collection.id, {
          provider_id: "pp_system_default",
          amount: 100,
          currency_code: "usd",
          data: {},
        })
        return { collection, session }
      }

      const createOrder = async (collectionId: string) => {
        const order = await orders.createOrders({
          email: "ana@example.com",
          currency_code: "usd",
          items: [{ title: "Mug", quantity: 1, unit_price: 100 }],
        } as any)
        await link({
          [Modules.ORDER]: { order_id: order.id },
          [Modules.PAYMENT]: { payment_collection_id: collectionId },
        })
        return order
      }

      const paymentsOf = async (sessionId: string) =>
        await payments.listPayments(
          { payment_session_id: sessionId },
          { relations: ["captures"] }
        )

      const transactionsOf = async (orderId: string) =>
        (await orders.listOrderTransactions({ order_id: orderId })).map(
          ({ amount, reference, reference_id }) => ({
            amount: Number(amount),
            reference,
            reference_id,
          })
        )

      const processEvent = async (
        action: PaymentActions,
        sessionId: string,
        amount = 100
      ) => {
        const { errors } = await processPaymentWorkflow(container).run({
          input: { action, data: { session_id: sessionId, amount } },
          throwOnError: false,
        })
        return errors.map(({ error }) => error.message)
      }

      /** The step after the payment's: the lock can't be let go the first time. */
      const lockFailsOnce = () =>
        jest
          .spyOn(container.resolve(Modules.LOCKING) as any, "release")
          .mockRejectedValueOnce(new Error("the lock is unreachable"))

      it("keeps a payment the provider already took when its capture can't be recorded", async () => {
        const { collection, session } = await createSession()
        const order = await createOrder(collection.id)

        // More than the payment: the capture is refused after the payment is created.
        const errors = await processEvent(PaymentActions.SUCCESSFUL, session.id, 500)
        expect(errors).toHaveLength(1)

        const [payment, ...others] = await paymentsOf(session.id)
        expect(others).toEqual([])
        expect(payment.canceled_at).toBeFalsy()
        expect(cancel).not.toHaveBeenCalled()

        // The provider sends it again, and now it is recorded.
        expect(await processEvent(PaymentActions.SUCCESSFUL, session.id)).toEqual([])
        const [paid] = await paymentsOf(session.id)
        expect(paid.id).toBe(payment.id)
        expect(paid.captured_at).toBeTruthy()
        expect(await transactionsOf(order.id)).toEqual([
          {
            amount: 100,
            reference: "capture",
            reference_id: paid.captures![0].id,
          },
        ])
      })

      it.each([
        { title: "a payment that was authorized", authorized: true },
        { title: "a payment made and captured at once", authorized: false },
      ])("keeps the capture of $title on its order", async ({ authorized }) => {
        const { collection, session } = await createSession()
        const order = await createOrder(collection.id)
        if (authorized) {
          await payments.authorizePaymentSession(session.id, {})
        }
        lockFailsOnce()

        expect(await processEvent(PaymentActions.SUCCESSFUL, session.id)).toEqual([
          "the lock is unreachable",
        ])

        const [payment] = await paymentsOf(session.id)
        expect(payment.captured_at).toBeTruthy()
        expect(payment.canceled_at).toBeFalsy()
        expect(await transactionsOf(order.id)).toEqual([
          {
            amount: 100,
            reference: "capture",
            reference_id: payment.captures![0].id,
          },
        ])
        expect(cancel).not.toHaveBeenCalled()
      })

      it.each([
        { title: "with no cart", cart: false },
        { title: "of an order made before it was authorized", cart: true },
      ])("keeps the authorization $title", async ({ cart: hasCart }) => {
        const { collection, session } = await createSession()
        const order = await createOrder(collection.id)
        if (hasCart) {
          const carts: ICartModuleService = container.resolve(Modules.CART)
          const cart = await carts.createCarts({ currency_code: "usd" })
          await link({
            [Modules.CART]: { cart_id: cart.id },
            [Modules.PAYMENT]: { payment_collection_id: collection.id },
          })
          await link({
            [Modules.ORDER]: { order_id: order.id },
            [Modules.CART]: { cart_id: cart.id },
          })
        }
        lockFailsOnce()

        expect(await processEvent(PaymentActions.AUTHORIZED, session.id)).toEqual([
          "the lock is unreachable",
        ])

        const [payment] = await paymentsOf(session.id)
        expect(payment.canceled_at).toBeFalsy()
        expect(cancel).not.toHaveBeenCalled()
        expect(
          (await payments.retrievePaymentCollection(collection.id)).status
        ).toBe("authorized")
      })
    })
  },
})
