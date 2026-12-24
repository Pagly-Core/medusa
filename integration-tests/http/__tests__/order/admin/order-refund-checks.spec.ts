import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

/**
 * Pagly: whatever refuses the cancellation of an order, or a refund of one of
 * its payments, does it before any money is given back.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let payment
    let inventoryItem
    let shippingOption
    let customer

    const post = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data
    const remove = async (path: string) =>
      (await api.delete(`/admin/${path}`, adminHeaders)).data
    const cancel = async () => {
      const { status, data } = await api
        .post(`/admin/orders/${order.id}/cancel`, {}, adminHeaders)
        .catch((e) => e.response)

      return { status, message: data.message }
    }
    const refund = async (amount?: number, idempotency_key?: string) => {
      const { status, data } = await api
        .post(
          `/admin/payments/${payment.id}/refund`,
          { amount, idempotency_key },
          adminHeaders
        )
        .catch((e) => e.response)

      return { status, message: data.message }
    }
    const DONE = { status: 200, message: undefined }

    /** What the provider is asked for from here on. */
    const listen = () => {
      const { paymentProviderService_: provider } = getContainer().resolve(
        Modules.PAYMENT
      ) as any
      const asked = jest.spyOn(provider, "refundPayment")

      return () =>
        asked.mock.calls.map(([, { amount }]: any) => Number(amount.value))
    }
    /** Takes `amount` off the order's total, so it is owed to the customer. */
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

    const readAll = async () => {
      const { data } = await api.get(
        `/admin/orders/${order.id}?fields=id,status,total,*summary,*credit_lines,*transactions,*payment_collections,*payment_collections.payments,*payment_collections.payments.captures,*payment_collections.payments.refunds`,
        adminHeaders
      )
      const { reservations } = (
        await api.get(
          `/admin/reservations?line_item_id[]=${order.items[0].id}`,
          adminHeaders
        )
      ).data

      return {
        order: data.order,
        reservations: reservations.map(({ id, quantity }) => ({
          id,
          quantity,
        })),
      }
    }
    const capture = async () => await post(`payments/${payment.id}/capture`)
    /** What went back, what the order says of it, and what is still pending. */
    const readRefunds = async () => {
      const { order } = await readAll()

      return {
        refunds: order.payment_collections[0].payments[0].refunds
          .map((r) => r.amount)
          .sort(),
        booked: order.transactions
          .filter((t) => t.reference === "refund")
          .map((t) => -t.amount)
          .sort(),
        credited: order.credit_lines
          .filter((c) => c.reference !== "owed")
          .map((c) => c.amount),
        pending: order.summary.pending_difference,
      }
    }
    /** All of it went back, once, and nothing is reserved. */
    const expectCanceled = async () => {
      const { order, reservations } = await readAll()
      const [paid] = order.payment_collections[0].payments

      expect(order.status).toEqual("canceled")
      expect(paid.refunds.map((r) => r.amount)).toEqual([paid.amount])
      expect(reservations).toEqual([])
    }

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      ;({ order, inventoryItem, shippingOption } = await createOrderSeeder({
        api,
        container,
      }))
      payment = order.payment_collections[0].payments[0]
      customer = await container.resolve(Modules.CUSTOMER).createCustomers({
        email: "somebody@example.com",
        has_account: true,
      })

      await dbUtils.snapshot()
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    const beginReturn = async () =>
      (await post("returns", { order_id: order.id })).return.id
    const OPEN: [
      name: string,
      open: () => Promise<string>,
      drop: (id: string) => Promise<unknown>
    ][] = [
      [
        "edit",
        async () => {
          await post("order-edits", { order_id: order.id })
          return order.id
        },
        async (id) => await remove(`order-edits/${id}`),
      ],
      [
        "edit",
        async () => {
          await post("order-edits", { order_id: order.id })
          await post(
            `order-edits/${order.id}/items/item/${order.items[0].id}`,
            { quantity: 2 }
          )
          await post(`order-edits/${order.id}/request`)
          return order.id
        },
        async (id) => await remove(`order-edits/${id}`),
      ],
      [
        "return",
        beginReturn,
        async (id) => await remove(`returns/${id}/request`),
      ],
      [
        "exchange",
        async () =>
          (await post("exchanges", { order_id: order.id })).exchange.id,
        async (id) => await remove(`exchanges/${id}/request`),
      ],
      [
        "claim",
        async () =>
          (await post("claims", { order_id: order.id, type: "refund" })).claim
            .id,
        async (id) => await remove(`claims/${id}/request`),
      ],
      [
        "transfer",
        async () => {
          await post(`orders/${order.id}/transfer`, {
            customer_id: customer.id,
          })
          return order.id
        },
        async (id) => await post(`orders/${id}/transfer/cancel`),
      ],
    ]

    describe.each(OPEN)("with an open %s", (name, open, drop) => {
      it("is refused with nothing given back, and can be once it is dropped", async () => {
        await capture()
        const id = await open()
        const before = await readAll()

        expect(await cancel()).toEqual({
          status: 400,
          message: `Cannot cancel an order with an open ${name}. Please confirm or cancel the ${name} first.`,
        })

        expect(await readAll()).toEqual(before)
        expect(before.reservations).toHaveLength(1)

        await drop(id)
        expect(await cancel()).toEqual(DONE)
        await expectCanceled()
      })

      it("keeps a payment that wasn't captured", async () => {
        await open()
        const before = await readAll()

        expect((await cancel()).status).toEqual(400)

        expect(await readAll()).toEqual(before)
        await capture()
      })

      const REFUSED = {
        status: 400,
        message: `Cannot refund more than the order owes with an open ${name}. Please confirm or cancel the ${name} first.`,
      }

      it("gives nothing by hand, however many times it is asked, until it is dropped", async () => {
        await capture()
        const id = await open()
        const before = await readAll()
        const asked = listen()

        const answers = [await refund(50), await refund(50)]

        expect(asked()).toEqual([])
        expect(answers).toEqual([REFUSED, REFUSED])
        expect(await readAll()).toEqual(before)

        await drop(id)
        expect(await refund(50)).toEqual(DONE)
        expect(asked()).toEqual([50])
        expect(await readRefunds()).toEqual({
          refunds: [50],
          booked: [50],
          credited: [50],
          pending: 0,
        })
      })

      it("gives what is owed by hand, and nothing over it", async () => {
        await capture()
        await owe(100)
        await open()
        const before = await readAll()
        const asked = listen()

        const answers = [await refund(150), await refund(150)]
        expect(asked()).toEqual([])
        expect(answers).toEqual([REFUSED, REFUSED])
        expect(await readAll()).toEqual(before)

        expect([await refund(30), await refund(70)]).toEqual([DONE, DONE])
        expect(asked()).toEqual([30, 70])
        expect(await readRefunds()).toEqual({
          refunds: [30, 70],
          booked: [30, 70],
          credited: [],
          pending: 0,
        })
      })
    })

    it("is refused with nothing given back while something of it is prepared", async () => {
      await capture()
      await post(`orders/${order.id}/fulfillments`, {
        items: [{ id: order.items[0].id, quantity: 1 }],
        shipping_option_id: shippingOption.id,
      })
      const before = await readAll()

      expect(await cancel()).toEqual({
        status: 400,
        message: "All fulfillments must be canceled before canceling an order",
      })

      expect(await readAll()).toEqual(before)
    })

    it("is refused with nothing given back when it is completed", async () => {
      await capture()
      await post(`orders/${order.id}/complete`)
      const before = await readAll()

      expect(await cancel()).toEqual({
        status: 400,
        message: expect.stringContaining("Cannot cancel a completed order"),
      })

      expect(await readAll()).toEqual(before)
    })

    it("gives it back once, however many times it is asked", async () => {
      await capture()

      expect(await cancel()).toEqual(DONE)
      expect(await cancel()).toEqual({
        status: 400,
        message: expect.stringContaining("has been canceled"),
      })

      await expectCanceled()
    })

    it("gives nothing back when its stock can't be let go", async () => {
      await capture()
      const before = await readAll()
      const locking = getContainer().resolve(Modules.LOCKING)
      await locking.acquire(inventoryItem.id, { ownerId: "somebody else" })

      try {
        expect((await cancel()).status).not.toEqual(200)

        expect(await readAll()).toEqual(before)
      } finally {
        await locking.release(inventoryItem.id, { ownerId: "somebody else" })
      }
      expect(await cancel()).toEqual(DONE)
      await expectCanceled()
    })

    describe("by hand, with no open change", () => {
      it.each([
        ["part of it, with nothing owed", 0, 50, [50]],
        ["all of it, with nothing owed", 0, undefined, [1200]],
        ["part of what is owed", 100, 30, []],
        ["what is owed", 100, 100, []],
        ["more than what is owed", 100, 150, [50]],
      ])("gives %s", async (_, owed, amount, credited) => {
        await capture()
        if (owed) {
          await owe(owed)
        }
        const asked = listen()

        expect(await refund(amount)).toEqual(DONE)

        const given = amount ?? 1200
        expect(asked()).toEqual([given])
        expect(await readRefunds()).toEqual({
          refunds: [given],
          booked: [given],
          credited,
          pending: Math.min(0, given - owed),
        })
      })
    })

    it("answers a refund already given again with its key, whatever was opened since", async () => {
      await capture()
      const asked = listen()
      expect(await refund(50, "once")).toEqual(DONE)
      await post("order-edits", { order_id: order.id })
      const before = await readAll()

      expect(await refund(50, "once")).toEqual(DONE)

      expect(asked()).toEqual([50])
      expect(await readAll()).toEqual(before)
    })

    it("finishes a refund the order didn't get to write, once the change opened since is dropped", async () => {
      await capture()
      const asked = listen()
      jest
        .spyOn(
          getContainer().resolve(Modules.ORDER) as any,
          "addOrderTransactions"
        )
        .mockRejectedValueOnce(new Error("the database went away"))
      expect((await refund(50, "once")).status).toEqual(500)
      await post("order-edits", { order_id: order.id })

      expect((await refund(50, "once")).status).toEqual(400)
      await remove(`order-edits/${order.id}`)
      expect(await refund(50, "once")).toEqual(DONE)

      expect(asked()).toEqual([50])
      expect(await readRefunds()).toEqual({
        refunds: [50],
        booked: [50],
        credited: [50],
        pending: 0,
      })
    })

    it("gives nothing by hand of a canceled order that can't write it, however many times it is asked", async () => {
      await capture()
      const { paymentProviderService_: provider } = getContainer().resolve(
        Modules.PAYMENT
      ) as any
      jest
        .spyOn(provider, "refundPayment")
        .mockRejectedValueOnce(new Error("Provider returned HTTP 503"))
      expect(await cancel()).toEqual(DONE)
      jest.restoreAllMocks()
      const before = await readAll()
      expect(before.order.status).toEqual("canceled")
      const asked = listen()

      const answers = [await refund(50), await refund(50)]

      expect(asked()).toEqual([])
      const refused = {
        status: 400,
        message:
          "Cannot refund more than a canceled order owes. Refund it from the payment provider's own dashboard instead.",
      }
      expect(answers).toEqual([refused, refused])
      expect(await readAll()).toEqual(before)
    })
  },
})
