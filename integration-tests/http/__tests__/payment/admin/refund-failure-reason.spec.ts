import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaError, Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

/** Pagly: a refund that failed says which error it was, and nothing else of it. */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let payment

    const post = async (path: string, body = {}) => {
      const { status, data } = await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)

      return { status, message: data.message }
    }
    const provider = () =>
      (
        getContainer().resolve(Modules.PAYMENT) as any
      ).paymentProviderService_.retrieveProvider("pp_system_default")
    const readRefunds = async () =>
      (
        await getContainer()
          .resolve(Modules.PAYMENT)
          .listRefunds({ payment_id: payment.id }, { withDeleted: true })
      ).map(({ status, metadata, deleted_at }: any) => ({
        status,
        metadata,
        isLive: !deleted_at,
      }))

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)
      ;({ order } = await createOrderSeeder({ api, container }))
      payment = order.payment_collections[0].payments[0]
      expect((await post(`payments/${payment.id}/capture`)).status).toEqual(200)

      await dbUtils.snapshot()
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    const REFUSES = () =>
      new MedusaError(
        MedusaError.Types.CONFLICT,
        "409 invalid_state: the card of ana@example.com has a chargeback",
        "invalid_state"
      )
    const TIMES_OUT = () =>
      Object.assign(new Error("no answer for ana@example.com in 100 ms"), {
        code: "ETIMEDOUT",
      })

    describe.each([
      ["refuses", REFUSES, 409, { type: "conflict", code: "invalid_state" }],
      ["times out", TIMES_OUT, 500, { type: null, code: "ETIMEDOUT" }],
    ])("the provider %s", (_, fail, status, refund_error) => {
      beforeEach(() => {
        jest.spyOn(provider(), "refundPayment").mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              setTimeout(() => reject(fail()), 100)
            })
        )
      })
      const FAILED = {
        status: "failed",
        metadata: { refund_error },
        isLive: false,
      }

      it("a refund by hand, which can be tried again", async () => {
        const body = { amount: 50, idempotency_key: "once" }

        expect((await post(`payments/${payment.id}/refund`, body)).status).toBe(
          status
        )
        expect(await readRefunds()).toEqual([FAILED])

        expect((await post(`payments/${payment.id}/refund`, body)).status).toBe(
          200
        )
        expect(await readRefunds()).toEqual([
          { status: "succeeded", metadata: {}, isLive: true },
        ])
      })

      it("the refund of an order that is canceled", async () => {
        expect((await post(`orders/${order.id}/cancel`)).status).toBe(200)

        expect(await readRefunds()).toEqual([FAILED])
      })
    })

    it("nobody can say it with the refund", async () => {
      const { status, message } = await post(`payments/${payment.id}/refund`, {
        amount: 50,
        metadata: { refund_error: { type: "conflict", code: "invalid_state" } },
      })

      expect(status).toBe(400)
      expect(message).toContain("metadata")
      expect(await readRefunds()).toEqual([])
    })
  },
})
