import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import { setTimeout as wait } from "node:timers/promises"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

/**
 * Pagly: a refund, or saldo given in its place, is sent with a key. However
 * many times the same one arrives, the customer gets the money once.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let payment
    let customerId

    type Answer = { status: number; code?: string; message?: string }
    const press = async (path: string, body = {}): Promise<Answer> => {
      const { status, data } = await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)

      return { status, code: data.code, message: data.message }
    }
    const refund = (
      amount: number | undefined,
      idempotency_key?: string,
      id = payment.id
    ) => press(`payments/${id}/refund`, { amount, idempotency_key })
    const DONE = { status: 200, code: undefined, message: undefined }

    const providers = () =>
      (getContainer().resolve(Modules.PAYMENT) as any).paymentProviderService_
    /** What the provider is asked for from here on. */
    const listen = () => {
      const asked = jest.spyOn(providers(), "refundPayment")

      return () =>
        asked.mock.calls.map(([, { amount }]: any) => Number(amount.value))
    }

    /** Changes what the order owes the customer by `amount`. */
    const owe = async (amount: number) => {
      const orders = getContainer().resolve(Modules.ORDER)
      const change = await orders.createOrderChange({
        order_id: order.id,
        change_type: "credit_line",
        actions: [
          {
            order_id: order.id,
            action: "CREDIT_LINE_ADD",
            reference: "owed",
            reference_id: "owed",
            amount,
          },
        ],
      })
      await orders.confirmOrderChange(change.id)
    }

    /** What went back, and what the order says of it. */
    const read = async () => {
      const { data } = await api.get(
        `/admin/orders/${order.id}?fields=id,*summary,*credit_lines,*transactions,*payment_collections.payments.refunds`,
        adminHeaders
      )
      const sorted = (amounts: number[]) => amounts.sort((a, b) => a - b)

      return {
        refunds: sorted(
          data.order.payment_collections.flatMap(({ payments }) =>
            payments.flatMap(({ refunds }) => refunds.map((r) => r.amount))
          )
        ),
        booked: sorted(
          data.order.transactions
            .filter((t) => t.reference === "refund")
            .map((t) => -t.amount)
        ),
        credited: sorted(
          data.order.credit_lines
            .filter((c) => c.reference !== "owed")
            .map((c) => c.amount)
        ),
        pending: data.order.summary.pending_difference,
      }
    }
    const given = (...amounts: number[]) => ({
      refunds: amounts,
      booked: amounts,
      credited: amounts,
      pending: 0,
    })

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      ;({ order } = await createOrderSeeder({ api, container }))
      payment = order.payment_collections[0].payments[0]
      await api.post(
        `/admin/payments/${payment.id}/capture`,
        undefined,
        adminHeaders
      )
      const { data } = await api.get(
        `/admin/orders/${order.id}?fields=customer_id`,
        adminHeaders
      )
      customerId = data.order.customer_id
      // Saldo is given to a customer with an account.
      await container
        .resolve(Modules.CUSTOMER)
        .updateCustomers(customerId, { has_account: true })

      await dbUtils.snapshot()
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    describe("the same refund sent again", () => {
      it.each([
        ["part of the payment", 50, 50],
        ["most of the payment", 800, 800],
        ["all of the payment", 1200, 1200],
        ["all of it, with no amount", undefined, 1200],
      ])("gives %s once, and answers as the first time", async (_, amount, gave) => {
        const asked = listen()

        expect(await refund(amount, "press-1")).toEqual(DONE)
        expect(await refund(amount, "press-1")).toEqual(DONE)
        expect(await refund(amount, "press-1")).toEqual(DONE)

        expect(asked()).toEqual([gave])
        expect(await read()).toEqual(given(gave))
      })

      it.each([50, 800, 1200])(
        "gives %d once when it arrives three times at the same moment",
        async (amount) => {
          const asked = listen()

          const answers = await Promise.all(
            [1, 2, 3].map(() => refund(amount, "press-1"))
          )

          expect(answers).toEqual([DONE, DONE, DONE])
          expect(asked()).toEqual([amount])
          expect(await read()).toEqual(given(amount))
        }
      )

      it("gives it once when it arrives while the first is with the provider", async () => {
        const provider = providers()
        const real = provider.refundPayment.bind(provider)
        const asked = jest
          .spyOn(provider, "refundPayment")
          .mockImplementation(async (...args) => {
            await wait(2000)
            return await real(...args)
          })

        const first = refund(800, "press-1")
        await wait(500)
        const again = refund(800, "press-1")

        expect([await first, await again]).toEqual([DONE, DONE])
        expect(asked).toHaveBeenCalledTimes(1)
        expect(await read()).toEqual(given(800))
      })

      it("finishes one the process died with, though another counts it already", async () => {
        const payments = getContainer().resolve(Modules.PAYMENT) as any
        const asked = listen()
        expect(await refund(800, "press-1")).toEqual(DONE)
        const { rows } = await dbConnection.raw(
          `update refund set status = 'pending', updated_at = now() - interval '20 minutes' where idempotency_key = 'press-1' returning id`
        )
        expect(rows).toHaveLength(1)

        expect(await refund(800, "press-1")).toEqual(DONE)

        // With the same key: the provider knows it is the same one.
        expect(asked()).toEqual([800, 800])
        expect(await payments.listRefunds({ payment_id: payment.id })).toEqual([
          expect.objectContaining({ id: rows[0].id, status: "succeeded" }),
        ])
        expect(await read()).toEqual(given(800))
      })
    })

    describe("the same key for something else", () => {
      const reused = (words: string) => ({
        status: 400,
        code: "refund_key_reused",
        message: expect.stringContaining(words),
      })

      it("refuses another amount, more or less, and gives nothing", async () => {
        const asked = listen()
        expect(await refund(300, "press-1")).toEqual(DONE)

        for (const amount of [200, 1200, undefined]) {
          expect(await refund(amount, "press-1")).toEqual(
            reused("another amount")
          )
        }

        expect(asked()).toEqual([300])
        expect(await read()).toEqual(given(300))
      })

      it("refuses another amount after the first one failed", async () => {
        const asked = jest
          .spyOn(providers(), "refundPayment")
          .mockRejectedValueOnce(new Error("The provider said no"))
        expect((await refund(300, "press-1")).status).not.toEqual(200)

        expect(await refund(200, "press-1")).toEqual(reused("another amount"))

        expect(asked).toHaveBeenCalledTimes(1)
        expect(await read()).toEqual(given())
      })

      it("refuses another payment, and gives nothing", async () => {
        await owe(-300)
        const { payment_collection } = (
          await api.post(
            `/admin/payment-collections`,
            { order_id: order.id, amount: 300 },
            adminHeaders
          )
        ).data
        const { payment_collection: paid } = (
          await api.post(
            `/admin/payment-collections/${payment_collection.id}/mark-as-paid?fields=id,*payments`,
            { order_id: order.id },
            adminHeaders
          )
        ).data
        const asked = listen()
        expect(await refund(100, "press-1")).toEqual(DONE)
        const before = await read()

        expect(await refund(100, "press-1", paid.payments[0].id)).toEqual(
          reused("another payment")
        )

        expect(asked()).toEqual([100])
        expect(await read()).toEqual(before)
      })
    })

    it("gives one that failed when it is sent again", async () => {
      const asked = jest
        .spyOn(providers(), "refundPayment")
        .mockRejectedValueOnce(new Error("The provider said no"))

      expect((await refund(300, "press-1")).status).not.toEqual(200)
      expect(await read()).toEqual(given())
      expect(await refund(300, "press-1")).toEqual(DONE)
      expect(await refund(300, "press-1")).toEqual(DONE)

      expect(asked).toHaveBeenCalledTimes(2)
      expect(await read()).toEqual(given(300))
    })

    it("keeps the note of the press that went, not of the one that failed", async () => {
      jest
        .spyOn(providers(), "refundPayment")
        .mockRejectedValueOnce(new Error("The provider said no"))
      const say = (note?: string) =>
        press(`payments/${payment.id}/refund`, {
          amount: 300,
          idempotency_key: "press-1",
          note,
        })
      const notes = async () => {
        const { data } = await api.get(
          `/admin/payments/${payment.id}?fields=*refunds`,
          adminHeaders
        )
        return data.payment.refunds.map(({ note }) => note)
      }

      expect((await say("wrong size")).status).not.toEqual(200)
      expect(await say("damaged item")).toEqual(DONE)
      expect(await notes()).toEqual(["damaged item"])
      // It went by then: nothing of it is written again.
      expect(await say("another")).toEqual(DONE)
      expect(await notes()).toEqual(["damaged item"])
    })

    it("gives two of the same amount on purpose, each with its own key", async () => {
      const asked = listen()

      expect(await refund(300, "press-1")).toEqual(DONE)
      expect(await refund(300, "press-2")).toEqual(DONE)

      expect(asked()).toEqual([300, 300])
      expect(await read()).toEqual(given(300, 300))
    })

    it("never sends one again by itself when the provider's answer is lost", async () => {
      const asked = jest
        .spyOn(providers(), "refundPayment")
        .mockRejectedValue(new Error("socket hang up"))

      expect((await refund(300, "press-1")).status).not.toEqual(200)
      await wait(1500)

      expect(asked).toHaveBeenCalledTimes(1)
      expect(await read()).toEqual(given())
    })

    it("writes only its own refund, at its own amount", async () => {
      const orders = getContainer().resolve(Modules.ORDER) as any
      jest
        .spyOn(orders, "addOrderTransactions")
        .mockRejectedValueOnce(new Error("the database went away"))
      expect((await refund(300, "press-1")).status).toEqual(500)

      expect(await refund(50, "press-2")).toEqual(DONE)
      expect((await read()).booked).toEqual([50])

      expect(await refund(300, "press-1")).toEqual(DONE)
      expect(await read()).toEqual(given(50, 300))
    })

    describe("saldo in place of money", () => {
      const credit = (amount: number, idempotency_key?: string) =>
        press(`orders/${order.id}/credit-lines`, {
          amount: -amount,
          reference: "refund",
          reference_id: order.id,
          idempotency_key,
        })
      const saldo = async () => {
        const { store_credit_accounts } = (
          await api.get(
            `/admin/store-credit-accounts?customer_id=${customerId}`,
            adminHeaders
          )
        ).data

        return store_credit_accounts.reduce((sum, a) => sum + a.balance, 0)
      }

      beforeEach(() => owe(500))

      it("is given once when it is sent again", async () => {
        expect(await credit(100, "press-1")).toEqual(DONE)
        expect(await credit(100, "press-1")).toEqual(DONE)

        expect(await saldo()).toEqual(100)
        expect((await read()).credited).toEqual([-100])
      })

      it("is given once when all of it is sent again", async () => {
        expect(await credit(500, "press-1")).toEqual(DONE)
        expect(await credit(500, "press-1")).toEqual(DONE)

        expect(await saldo()).toEqual(500)
      })

      it("is given once when it arrives three times at the same moment", async () => {
        const answers = await Promise.all(
          [1, 2, 3].map(() => credit(100, "press-1"))
        )

        expect(answers).toEqual([DONE, DONE, DONE])
        expect(await saldo()).toEqual(100)
        expect((await read()).credited).toEqual([-100])
      })

      it("is refused for another amount with the same key", async () => {
        expect(await credit(100, "press-1")).toEqual(DONE)

        expect(await credit(50, "press-1")).toEqual({
          status: 400,
          code: "refund_key_reused",
          message: expect.stringContaining("another amount"),
        })
        expect(await saldo()).toEqual(100)
      })

      it("is given twice on purpose, each with its own key", async () => {
        expect(await credit(100, "press-1")).toEqual(DONE)
        expect(await credit(100, "press-2")).toEqual(DONE)

        expect(await saldo()).toEqual(200)
      })

      it("is given when it is sent again after it failed", async () => {
        const orders = getContainer().resolve(Modules.ORDER) as any
        jest
          .spyOn(orders, "confirmOrderChange")
          .mockRejectedValueOnce(new Error("the database went away"))
        expect((await credit(100, "press-1")).status).not.toEqual(200)

        expect(await credit(100, "press-1")).toEqual(DONE)
        expect(await saldo()).toEqual(100)
      })
    })
  },
})
