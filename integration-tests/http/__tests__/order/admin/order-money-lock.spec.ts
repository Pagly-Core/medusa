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
 * Pagly: while an order is canceled, or a payment of it is refunded, whatever
 * else would change what it owes waits, and then reads the order as it is left.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let payment
    let customer

    type Answer = { status: number; message?: string }
    const press = async (path: string, body = {}): Promise<Answer> => {
      const { status, data } = await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)

      return { status, message: data.message }
    }
    const cancel = () => press(`orders/${order.id}/cancel`)
    const refund = (amount?: number) =>
      press(`payments/${payment.id}/refund`, { amount })
    const DONE = { status: 200, message: undefined }
    const CANCELED = {
      status: 400,
      message: expect.stringContaining("has been canceled"),
    }

    /**
     * Leaves `first` with the provider, starts `second`, and lets `first` go
     * on once `second` got as far as it could.
     */
    const during = async (
      first: () => Promise<Answer>,
      second: () => Promise<Answer>
    ) => {
      const { paymentProviderService_: provider } = getContainer().resolve(
        Modules.PAYMENT
      ) as any
      const real = provider.refundPayment.bind(provider)
      let goOn: () => void = () => {}
      const canGoOn = new Promise<void>((resolve) => (goOn = resolve))
      const isThere = new Promise<void>((resolve) => {
        jest
          .spyOn(provider, "refundPayment")
          .mockImplementationOnce(async (...args) => {
            resolve()
            await canGoOn
            return await real(...args)
          })
      })

      const one = first()
      await isThere
      const other = second()
      await Promise.race([other, wait(1000)])
      goOn()

      return [await one, await other]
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

    /** What went back, and what the order says of it. */
    const read = async () => {
      const { data } = await api.get(
        `/admin/orders/${order.id}?fields=id,status,*summary,*credit_lines,*transactions,*payment_collections.payments.refunds`,
        adminHeaders
      )
      const open = await getContainer()
        .resolve(Modules.ORDER)
        .listOrderChanges({
          order_id: order.id,
          status: ["pending", "requested"],
        })
      const { reservations } = (
        await api.get(
          `/admin/reservations?line_item_id[]=${order.items[0].id}`,
          adminHeaders
        )
      ).data
      const sorted = (amounts: number[]) => amounts.sort((a, b) => a - b)

      return {
        status: data.order.status,
        refunds: sorted(
          data.order.payment_collections[0].payments[0].refunds.map(
            (r) => r.amount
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
        open: open.map((c) => c.change_type),
        reserved: reservations.length,
      }
    }
    const canceledWith = (amounts: number[]) => ({
      status: "canceled",
      refunds: amounts,
      booked: amounts,
      credited: amounts,
      pending: 0,
      open: [],
      reserved: 0,
    })
    const stillOpenWith = (
      refunds: number[],
      credited: number[],
      open: string[] = []
    ) => ({
      status: "pending",
      refunds,
      booked: refunds,
      credited,
      pending: 0,
      open,
      reserved: 1,
    })

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      ;({ order } = await createOrderSeeder({ api, container }))
      payment = order.payment_collections[0].payments[0]
      await api.post(`/admin/payments/${payment.id}/capture`, {}, adminHeaders)
      customer = await container.resolve(Modules.CUSTOMER).createCustomers({
        email: "somebody@example.com",
        has_account: true,
      })

      await dbUtils.snapshot()
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it("is canceled once when it is asked twice at the same time", async () => {
      expect(await during(cancel, cancel)).toEqual([DONE, CANCELED])

      expect(await read()).toEqual(canceledWith([1200]))
    })

    it("is canceled once when both begin at the same time", async () => {
      const answers = await Promise.all([cancel(), cancel()])

      expect(answers.sort((a, b) => a.status - b.status)).toEqual([
        DONE,
        CANCELED,
      ])
      expect(await read()).toEqual(canceledWith([1200]))
    })

    it("gives back the rest when it is canceled during a refund by hand", async () => {
      expect(await during(() => refund(50), cancel)).toEqual([DONE, DONE])

      expect(await read()).toEqual(canceledWith([50, 1150]))
    })

    it("gives nothing by hand while it is canceled", async () => {
      const [canceled, refunded] = await during(cancel, () => refund(50))

      expect(canceled).toEqual(DONE)
      expect(refunded.status).toEqual(400)
      expect(await read()).toEqual(canceledWith([1200]))
    })

    it("writes both refunds by hand made at the same time", async () => {
      expect(
        await during(
          () => refund(50),
          () => refund(30)
        )
      ).toEqual([DONE, DONE])

      expect(await read()).toEqual(stillOpenWith([30, 50], [30, 50]))
    })

    it("counts what it owes once for two refunds made at the same time", async () => {
      await owe(100)

      expect(
        await during(
          () => refund(100),
          () => refund(100)
        )
      ).toEqual([DONE, DONE])

      expect(await read()).toEqual(stillOpenWith([100, 100], [100]))
    })

    it("doesn't give in credit what is being refunded", async () => {
      await getContainer()
        .resolve(Modules.ORDER)
        .updateOrders(order.id, { customer_id: customer.id })
      await owe(100)

      expect(
        await during(
          () => refund(100),
          () =>
            press(`orders/${order.id}/credit-lines`, {
              amount: -100,
              reference: "order",
              reference_id: order.id,
            })
        )
      ).toEqual([
        DONE,
        {
          status: 400,
          message: expect.stringContaining("Can only create credit lines if"),
        },
      ])

      const { data } = await api.get(
        `/admin/store-credit-accounts?customer_id=${customer.id}`,
        adminHeaders
      )
      expect(data.store_credit_accounts).toEqual([])
      expect(await read()).toEqual(stillOpenWith([100], []))
    })

    const OPENING: [string, () => Promise<Answer>, string][] = [
      ["edit", () => press("order-edits", { order_id: order.id }), "edit"],
      [
        "return",
        () => press("returns", { order_id: order.id }),
        "return_request",
      ],
      [
        "exchange",
        () => press("exchanges", { order_id: order.id }),
        "exchange",
      ],
      [
        "claim",
        () => press("claims", { order_id: order.id, type: "refund" }),
        "claim",
      ],
      [
        "transfer",
        () =>
          press(`orders/${order.id}/transfer`, { customer_id: customer.id }),
        "transfer",
      ],
    ]

    describe.each(OPENING)("with an %s begun meanwhile", (_, begin, type) => {
      it("is canceled, and the other is refused", async () => {
        const [canceled, begun] = await during(cancel, begin)

        expect(canceled).toEqual(DONE)
        expect(begun).toEqual(CANCELED)
        expect(await read()).toEqual(canceledWith([1200]))
      })

      it("writes the refund by hand, and then the other begins", async () => {
        expect(await during(() => refund(50), begin)).toEqual([DONE, DONE])

        expect(await read()).toEqual(stillOpenWith([50], [50], [type]))
      })
    })

    it("is canceled, and isn't given to a guest meanwhile", async () => {
      const [canceled, given] = await during(cancel, () =>
        press(`orders/${order.id}/transfer/guest`, {
          email: "guest@example.com",
        })
      )

      expect(canceled).toEqual(DONE)
      expect(given).toEqual(CANCELED)
      expect(await read()).toEqual(canceledWith([1200]))
    })

    it("keeps what was given back when the order can't be let go", async () => {
      const locking = getContainer().resolve(Modules.LOCKING)
      const release = locking.release.bind(locking)
      jest
        .spyOn(locking, "release")
        .mockImplementation(async (...args: Parameters<typeof release>) => {
          if ([args[0]].flat().includes(order.id)) {
            throw new Error("the locks can't be reached")
          }
          return await release(...args)
        })

      expect(await refund(50)).toEqual(DONE)

      expect(await read()).toEqual(stillOpenWith([50], [50]))
      jest.restoreAllMocks()
      await locking.releaseAll()
    })
  },
})
