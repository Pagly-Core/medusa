import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(60000)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let adminUser

    beforeAll(async () => {
      const container = getContainer()
      ;({ user: adminUser } = await createAdminUser(
        dbConnection,
        adminHeaders,
        container
      ))
      const result = await createOrderSeeder({ api, container })
      order = result.order

      await dbUtils.snapshot()
    })

    describe("POST /admin/payment-collections/:id/mark-as-paid", () => {
      const createCollection = async () => {
        return (
          await api.post(
            "/admin/payment-collections",
            { order_id: order.id, amount: 100 },
            adminHeaders
          )
        ).data.payment_collection
      }

      const getCollectionPayments = async (collectionId) => {
        const { data } = await api.get(
          `/admin/orders/${order.id}?fields=id,*payment_collections.payments`,
          adminHeaders
        )
        return data.order.payment_collections.find(
          (pc) => pc.id === collectionId
        ).payments
      }

      it("records the captured payment under the system provider by default", async () => {
        const collection = await createCollection()

        const { data } = await api.post(
          `/admin/payment-collections/${collection.id}/mark-as-paid`,
          { order_id: order.id },
          adminHeaders
        )

        expect(data.payment_collection).toEqual(
          expect.objectContaining({ status: "completed" })
        )

        const payments = await getCollectionPayments(collection.id)
        expect(payments).toEqual([
          expect.objectContaining({
            provider_id: "pp_system_default",
            amount: 100,
          }),
        ])
        expect(payments[0].captured_at).toBeTruthy()
      })

      it("marks one that is still awaiting after its charge, unanswered at first, was refused", async () => {
        const collection = await createCollection()
        const payments: any = getContainer().resolve(Modules.PAYMENT)
        const session = await payments.createPaymentSession(collection.id, {
          provider_id: "pp_pending-auth_pending-auth",
          currency_code: collection.currency_code,
          amount: 100,
          data: {},
        })
        expect(
          await payments.authorizePaymentSession(session.id, {})
        ).toBeNull()
        expect(await payments.retrievePaymentCollection(collection.id)).toEqual(
          expect.objectContaining({ status: "awaiting" })
        )

        // While nobody knows how it ended, it isn't paid some other way.
        const waiting = await api
          .post(
            `/admin/payment-collections/${collection.id}/mark-as-paid`,
            { order_id: order.id },
            adminHeaders
          )
          .catch((e) => e)
        expect(waiting.response.status).toEqual(400)

        // The card was refused.
        await payments.updatePaymentSessions({
          id: session.id,
          status: "error",
        })

        const { data } = await api.post(
          `/admin/payment-collections/${collection.id}/mark-as-paid`,
          { order_id: order.id },
          adminHeaders
        )
        expect(data.payment_collection).toEqual(
          expect.objectContaining({ status: "completed" })
        )
        expect(await getCollectionPayments(collection.id)).toHaveLength(1)

        const error = await api
          .post(
            `/admin/payment-collections/${collection.id}/mark-as-paid`,
            { order_id: order.id },
            adminHeaders
          )
          .catch((e) => e)
        expect(error.response.status).toEqual(400)
      })

      it("records the captured payment under the provider passed in provider_id", async () => {
        const collection = await createCollection()

        const { data } = await api.post(
          `/admin/payment-collections/${collection.id}/mark-as-paid`,
          { order_id: order.id, provider_id: "pp_system_default_2" },
          adminHeaders
        )

        expect(data.payment_collection).toEqual(
          expect.objectContaining({ status: "completed" })
        )

        const payments = await getCollectionPayments(collection.id)
        expect(payments).toEqual([
          expect.objectContaining({
            provider_id: "pp_system_default_2",
            amount: 100,
          }),
        ])
        expect(payments[0].captured_at).toBeTruthy()
      })

      it("records the acting admin user on the capture", async () => {
        const collection = await createCollection()

        await api.post(
          `/admin/payment-collections/${collection.id}/mark-as-paid`,
          { order_id: order.id },
          adminHeaders
        )

        const payments = await getCollectionPayments(collection.id)
        const { data } = await api.get(
          `/admin/payments/${payments[0].id}?fields=id,*captures`,
          adminHeaders
        )

        expect(data.payment.captures).toEqual([
          expect.objectContaining({ created_by: adminUser.id }),
        ])
      })
    })
  },
})
