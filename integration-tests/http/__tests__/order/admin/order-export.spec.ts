import { exportOrdersStep } from "@medusajs/core-flows"
import {
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import { csv2json } from "json-2-csv"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("the orders' export", () => {
      let order
      let files

      beforeEach(async () => {
        const container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        order = (await createOrderSeeder({ api, container })).order
        files = jest.spyOn(container.resolve(Modules.FILE), "getUploadStream")
      })
      afterEach(() => files.mockRestore())

      /** Pressed as the admin's button does it: its file, row by row. */
      const exported = async () => {
        const { status } = await api.post(
          "/admin/orders/export",
          {},
          adminHeaders
        )
        expect(status).toBe(202)

        const { fileKey, promise } = await files.mock.results.at(-1).value
        await promise

        const csv = await getContainer()
          .resolve(Modules.FILE)
          .getAsBuffer(fileKey)

        return csv2json(csv.toString("utf-8")) as Record<string, unknown>[]
      }

      const numberIt = (number: string) =>
        dbConnection.raw(
          `UPDATE "order" SET custom_display_id = ? WHERE id = ?`,
          [number, order.id]
        )

      const credit = async (reference: string, amount: number) => {
        const orders = getContainer().resolve(Modules.ORDER)
        // A refund is a new version of the order.
        const { version } = await orders.retrieveOrder(order.id)
        await orders.createOrderCreditLines([
          {
            order_id: order.id,
            reference,
            reference_id: `${reference}_1`,
            amount,
            version,
          },
        ])
      }

      it("has the number the order has everywhere else", async () => {
        await numberIt("1024")

        expect(await exported()).toEqual([
          expect.objectContaining({ Order_ID: order.id, Display_ID: 1024 }),
        ])
      })

      it("has the shared counter's for an order without one of its own", async () => {
        const [row] = await exported()

        expect(row.Display_ID).toBe(order.display_id)
      })

      it("says what gift cards paid and what was given back, as the order does", async () => {
        const payment = order.payment_collections[0].payments[0]

        await api.post(
          `/admin/payments/${payment.id}/capture`,
          {},
          adminHeaders
        )
        await api.post(
          `/admin/payments/${payment.id}/refund`,
          { amount: 30.5 },
          adminHeaders
        )
        await credit("gift-card", 20)
        await credit("store-credit", 5)
        // Given back as store credit, and by hand.
        await credit("refund", -10)
        await credit("pagly_return_by_hand", -2.25)
        // Puts the total right: nobody paid it, nor got it.
        await credit("pagly_return_covered", 7)

        const { data } = await api.get(
          `/admin/orders/${order.id}?fields=total,item_subtotal,shipping_subtotal,tax_total,credit_lines.*,payment_collections.refunded_amount`,
          adminHeaders
        )
        const [row] = await exported()

        expect(data.order.payment_collections[0].refunded_amount).toBe(30.5)
        expect(data.order.credit_lines).toHaveLength(6)
        expect(row).toEqual(
          expect.objectContaining({
            "Gift Card Total": 20,
            "Store Credit Total": 5,
            // What went back raises the total again; the refund and what the
            // store covers lower it.
            "Adjustments Total": -25.25,
            "Refunded Total": 42.75,
            Subtotal: data.order.item_subtotal,
            "Shipping Total": data.order.shipping_subtotal,
            "Discount Total": 0,
            "Tax Total": data.order.tax_total,
            Total: data.order.total,
          })
        )
      })

      it("isn't misled by a refund's reason that is named as a gift card or a refund", async () => {
        const payment = order.payment_collections[0].payments[0]
        await api.post(
          `/admin/payments/${payment.id}/capture`,
          {},
          adminHeaders
        )
        // Over what is owed, each writes a credit line under its reason's name.
        for (const [label, amount] of [
          ["refund", 30],
          ["gift-card", 15],
        ]) {
          const { refund_reason } = (
            await api.post(
              "/admin/refund-reasons",
              { label, code: `${label}-reason` },
              adminHeaders
            )
          ).data
          await api.post(
            `/admin/payments/${payment.id}/refund`,
            { amount, refund_reason_id: refund_reason.id },
            adminHeaders
          )
        }

        const { credit_lines } = (
          await api.get(
            `/admin/orders/${order.id}?fields=credit_lines.reference`,
            adminHeaders
          )
        ).data.order
        const [row] = await exported()

        expect(credit_lines.map(({ reference }) => reference).sort()).toEqual([
          "gift-card",
          "refund",
        ])
        expect(row).toEqual(
          expect.objectContaining({
            "Gift Card Total": 0,
            "Refunded Total": 45,
          })
        )
      })

      it("says none of either for an order with none, not nothing", async () => {
        const [row] = await exported()

        expect(row).toEqual(
          expect.objectContaining({ "Gift Card Total": 0, "Refunded Total": 0 })
        )
      })

      it("has them whatever fields its caller asks for", async () => {
        await numberIt("1024")
        await credit("gift-card", 20)

        const test = createWorkflow(
          "test-export-few-fields",
          () =>
            new WorkflowResponse(
              exportOrdersStep({ select: ["id"], filter: { id: [order.id] } })
            )
        )
        const { result } = await test(getContainer()).run()
        const csv = await getContainer()
          .resolve(Modules.FILE)
          .getAsBuffer(result.id)

        expect(csv2json(csv.toString("utf-8"))).toEqual([
          expect.objectContaining({ Display_ID: 1024, "Gift Card Total": 20 }),
        ])
      })
    })
  },
})
