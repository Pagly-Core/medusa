import {
  cancelOrderWorkflow,
  updatePaymentCollectionStep,
} from "@medusajs/core-flows"
import { createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IOrderModuleService, IPaymentModuleService } from "@medusajs/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/utils"

jest.setTimeout(100000)

const laterStepFails = createStep("later-step-fails", async () => {
  throw new Error("a later step failed")
})

const updateThenFail = createWorkflow(
  "update-payment-collection-then-fail",
  (input: any) => {
    updatePaymentCollectionStep(input)
    laterStepFails()
  }
)

const cancelThenFail = createWorkflow(
  "cancel-order-then-fail",
  (input: any) => {
    cancelOrderWorkflow.runAsStep({ input })
    laterStepFails()
  }
)

/** When a later step fails, a payment collection goes back to what it was, its status too. */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ getContainer }) => {
    describe("updatePaymentCollectionStep: a later step fails", () => {
      let container
      let payments: IPaymentModuleService

      beforeAll(() => {
        container = getContainer()
        payments = container.resolve(Modules.PAYMENT)
      })

      const create = async (status?: string) => {
        const [{ id }] = await payments.createPaymentCollections([
          { currency_code: "usd", amount: 100, metadata: { gift: "yes" } },
        ])
        if (status) {
          await payments.updatePaymentCollections(id, { status } as any)
        }
        return id
      }

      const read = async (id: string) => {
        const { status, amount, currency_code, metadata } =
          await payments.retrievePaymentCollection(id)
        return { status, amount: Number(amount), currency_code, metadata }
      }

      const failing = async (workflow: typeof updateThenFail, input: any) => {
        const { errors } = await workflow(container).run({
          input,
          throwOnError: false,
        })
        expect(errors[0].error.message).toBe("a later step failed")
      }

      it("puts back the status of each one", async () => {
        const ids = [
          await create("completed"),
          await create("awaiting"),
          await create(),
        ]
        const before = await Promise.all(ids.map(read))

        await failing(updateThenFail, {
          selector: { id: ids },
          update: { status: "canceled" },
        })

        expect(await Promise.all(ids.map(read))).toEqual(before)
        expect(before.map(({ status }) => status)).toEqual([
          "completed",
          "awaiting",
          "not_paid",
        ])
      })

      it("puts back a status changed with an amount", async () => {
        const id = await create("awaiting")

        await failing(updateThenFail, {
          selector: { id },
          update: { status: "canceled", amount: 5 },
        })

        expect(await read(id)).toEqual({
          status: "awaiting",
          amount: 100,
          currency_code: "usd",
          metadata: { gift: "yes" },
        })
      })

      it("leaves an order that wasn't cancelled after all with its collection as it was", async () => {
        const id = await create("awaiting")
        const orders: IOrderModuleService = container.resolve(Modules.ORDER)
        const order = await orders.createOrders({
          email: "ana@example.com",
          currency_code: "usd",
          items: [{ title: "Mug", quantity: 1, unit_price: 100 }],
        } as any)
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.ORDER]: { order_id: order.id },
          [Modules.PAYMENT]: { payment_collection_id: id },
        })

        await failing(cancelThenFail as any, { order_id: order.id })

        expect((await orders.retrieveOrder(order.id)).status).toBe("pending")
        expect((await read(id)).status).toBe("awaiting")
      })

      const held = async () => {
        const id = await create()
        const session = await payments.createPaymentSession(id, {
          provider_id: "pp_system_default",
          amount: 100,
          currency_code: "usd",
          data: {},
        })
        const payment = await payments.authorizePaymentSession(session.id, {})
        expect((await read(id)).status).toBe("authorized")
        return { id, payment }
      }

      it("doesn't say that a payment is held once it was let go", async () => {
        const { id, payment } = await held()
        const orders: IOrderModuleService = container.resolve(Modules.ORDER)
        const order = await orders.createOrders({
          email: "ana@example.com",
          currency_code: "usd",
          items: [{ title: "Mug", quantity: 1, unit_price: 100 }],
        } as any)
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.ORDER]: { order_id: order.id },
          [Modules.PAYMENT]: { payment_collection_id: id },
        })

        await failing(cancelThenFail as any, { order_id: order.id })

        expect((await orders.retrieveOrder(order.id)).status).toBe("pending")
        const after = await payments.retrievePayment(payment.id)
        expect(after.canceled_at).toBeTruthy()
        expect((await read(id)).status).toBe("canceled")
      })

      it("says that a payment is held while it still is", async () => {
        const { id } = await held()

        await failing(updateThenFail, {
          selector: { id },
          update: { status: "canceled" },
        })

        expect((await read(id)).status).toBe("authorized")
      })

      it("leaves the status alone when only the amount was changed", async () => {
        const id = await create("awaiting")

        await failing(updateThenFail, { selector: { id }, update: { amount: 5 } })

        expect(await read(id)).toMatchObject({ status: "awaiting", amount: 100 })
      })
    })
  },
})
