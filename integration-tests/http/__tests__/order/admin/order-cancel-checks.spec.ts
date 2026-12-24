import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

/**
 * Pagly: whatever refuses the cancellation of an order does it before its
 * money is given back.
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
    const DONE = { status: 200, message: undefined }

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
  },
})
