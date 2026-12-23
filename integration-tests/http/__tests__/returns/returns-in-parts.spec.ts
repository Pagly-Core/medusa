import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules, OrderWorkflowEvents } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { setupTaxStructure } from "../../../modules/__tests__/fixtures"
import { createOrderSeeder, sendOrderItems } from "../fixtures/order"

jest.setTimeout(300000)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let large
    let small
    let inventoryItem
    let location

    beforeAll(async () => {
      const container = getContainer()

      await setupTaxStructure(container.resolve(Modules.TAX))
      await createAdminUser(dbConnection, adminHeaders, container)

      const shippingProfile = (
        await api.post(
          `/admin/shipping-profiles`,
          { name: "Test", type: "default" },
          adminHeaders
        )
      ).data.shipping_profile

      inventoryItem = (
        await api.post(
          `/admin/inventory-items`,
          { sku: "shared" },
          adminHeaders
        )
      ).data.inventory_item

      const variant = (size: string) => ({
        title: size,
        sku: `test-${size}`,
        options: { size },
        prices: [{ currency_code: "usd", amount: 100 }],
        inventory_items: [
          { inventory_item_id: inventoryItem.id, required_quantity: 1 },
        ],
      })

      // Two sizes made of the same stock.
      const product = (
        await api.post(
          "/admin/products",
          {
            title: "Test product",
            status: "published",
            shipping_profile_id: shippingProfile.id,
            options: [{ title: "size", values: ["large", "small"] }],
            variants: [variant("large"), variant("small")],
          },
          adminHeaders
        )
      ).data.product

      const seeders = await createOrderSeeder({
        api,
        container,
        productOverride: product,
        inventoryItemOverride: inventoryItem,
        shippingProfileOverride: shippingProfile,
        additionalProducts: product.variants.map((v) => ({
          variant_id: v.id,
          quantity: 3,
        })),
      })

      order = seeders.order
      location = seeders.stockLocation
      // The seeder adds a line of one unit.
      const line = (size: string) =>
        order.items.find((i) => i.variant_title === size && i.quantity === 3)
      large = line("large")
      small = line("small")

      await sendOrderItems({
        api,
        orderId: order.id,
        items: [
          { id: large.id, quantity: 3 },
          { id: small.id, quantity: 3 },
        ],
      })

      await dbUtils.snapshot()
    })

    const requestReturn = async (
      items: { id: string; quantity: number; reason_id?: string }[]
    ) => {
      const id = (
        await api.post(
          "/admin/returns",
          { order_id: order.id, location_id: location.id },
          adminHeaders
        )
      ).data.return.id

      await api.post(
        `/admin/returns/${id}/request-items`,
        { items },
        adminHeaders
      )
      await api.post(`/admin/returns/${id}/request`, {}, adminHeaders)

      return id
    }

    const receive = async (
      returnId: string,
      {
        items = [],
        damaged = [],
      }: {
        items?: { id: string; quantity: number }[]
        damaged?: { id: string; quantity: number }[]
      }
    ) => {
      await api.post(`/admin/returns/${returnId}/receive`, {}, adminHeaders)
      if (items.length) {
        await api.post(
          `/admin/returns/${returnId}/receive-items`,
          { items },
          adminHeaders
        )
      }
      if (damaged.length) {
        await api.post(
          `/admin/returns/${returnId}/dismiss-items`,
          { items: damaged },
          adminHeaders
        )
      }

      return await api.post(
        `/admin/returns/${returnId}/receive/confirm`,
        {},
        adminHeaders
      )
    }

    const getReturn = async (id: string) =>
      (
        await api.get(
          `/admin/returns/${id}?fields=id,status,received_at,*items`,
          adminHeaders
        )
      ).data.return

    const getItem = async (id: string) =>
      (
        await api.get(`/admin/orders/${order.id}`, adminHeaders)
      ).data.order.items.find((i) => i.id === id)

    const getStock = async () =>
      (
        await api.get(
          `/admin/inventory-items/${inventoryItem.id}/location-levels?location_id[]=${location.id}`,
          adminHeaders
        )
      ).data.inventory_levels[0].stocked_quantity

    describe("receiving in parts", () => {
      it("adds each receipt to the earlier ones, and ends when all is back", async () => {
        const stock = await getStock()
        const id = await requestReturn([{ id: large.id, quantity: 3 }])

        await receive(id, { items: [{ id: large.id, quantity: 1 }] })
        expect(await getReturn(id)).toMatchObject({
          status: "partially_received",
          received_at: null,
          items: [{ received_quantity: 1, damaged_quantity: 0 }],
        })

        await receive(id, { damaged: [{ id: large.id, quantity: 1 }] })
        expect(await getReturn(id)).toMatchObject({
          status: "partially_received",
          items: [{ received_quantity: 2, damaged_quantity: 1 }],
        })

        await receive(id, { items: [{ id: large.id, quantity: 1 }] })
        expect(await getReturn(id)).toMatchObject({
          status: "received",
          received_at: expect.any(String),
          items: [{ received_quantity: 3, damaged_quantity: 1 }],
        })

        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          return_received_quantity: 2,
          return_dismissed_quantity: 1,
        })
        // The damaged one isn't for sale.
        expect(await getStock()).toEqual(stock + 2)
      })

      it("restocks two lines that share an inventory item", async () => {
        const stock = await getStock()
        const id = await requestReturn([
          { id: large.id, quantity: 1 },
          { id: small.id, quantity: 2 },
        ])

        await receive(id, {
          items: [
            { id: large.id, quantity: 1 },
            { id: small.id, quantity: 2 },
          ],
        })

        expect(await getStock()).toEqual(stock + 3)
      })

      it("fills the rows of a line returned for two reasons", async () => {
        const reason = async (value: string) =>
          (
            await api.post(
              "/admin/return-reasons",
              { value, label: value },
              adminHeaders
            )
          ).data.return_reason.id

        const id = await requestReturn([
          { id: large.id, quantity: 1, reason_id: await reason("size") },
          { id: large.id, quantity: 2, reason_id: await reason("color") },
        ])

        await receive(id, { items: [{ id: large.id, quantity: 2 }] })
        expect((await getReturn(id)).status).toEqual("partially_received")

        await receive(id, { items: [{ id: large.id, quantity: 1 }] })

        const received = await getReturn(id)
        expect(received.status).toEqual("received")
        for (const item of received.items) {
          expect(item.received_quantity).toEqual(item.quantity)
        }
      })

      it("receives no more than what the return is for", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 1 }])
        // The line has two units on their way, one of them in another return.
        await requestReturn([{ id: large.id, quantity: 1 }])

        const { response } = await receive(id, {
          items: [{ id: large.id, quantity: 2 }],
        }).catch((e) => e)

        expect(response.status).toEqual(400)
        expect(response.data.message).toEqual(
          `Cannot receive more items than what the return is for: item ${large.id}.`
        )
        expect(await getReturn(id)).toMatchObject({
          status: "requested",
          items: [{ received_quantity: 0 }],
        })
      })
    })

    describe("POST /admin/returns/:id/close", () => {
      const close = async (id: string, body = {}) =>
        await api
          .post(`/admin/returns/${id}/close`, body, adminHeaders)
          .catch((e) => e.response)

      it("closes a return with what arrived, and frees the rest", async () => {
        const emitted = jest.spyOn(
          getContainer().resolve(Modules.EVENT_BUS),
          "emit"
        )
        const id = await requestReturn([
          { id: large.id, quantity: 3 },
          { id: small.id, quantity: 1 },
        ])
        await receive(id, {
          items: [{ id: large.id, quantity: 1 }],
          damaged: [{ id: large.id, quantity: 1 }],
        })
        const stock = await getStock()

        const response = await close(id, { no_notification: true })

        expect(response.status).toEqual(200)
        expect(response.data.return).toMatchObject({ id, status: "received" })
        expect(response.data.order_preview.id).toEqual(order.id)

        const closed = await getReturn(id)
        expect(closed).toMatchObject({
          status: "received",
          received_at: expect.any(String),
          items: [
            {
              item_id: large.id,
              quantity: 2,
              received_quantity: 2,
              damaged_quantity: 1,
            },
          ],
        })
        expect(closed.items).toHaveLength(1)

        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          return_received_quantity: 1,
          return_dismissed_quantity: 1,
        })
        expect((await getItem(small.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          return_received_quantity: 0,
        })
        expect(await getStock()).toEqual(stock)

        expect(
          emitted.mock.calls
            .flat(2)
            .filter((e: any) => e?.name === OrderWorkflowEvents.RETURN_CLOSED)
            .map((e: any) => e.data)
        ).toEqual([
          { order_id: order.id, return_id: id, no_notification: true },
        ])
        emitted.mockRestore()

        // What never arrived can be asked back again, and what did can't.
        await requestReturn([
          { id: large.id, quantity: 1 },
          { id: small.id, quantity: 3 },
        ])
        const tooMany = await requestReturn([
          { id: large.id, quantity: 1 },
        ]).catch((e) => e.response)
        expect(tooMany.status).toEqual(400)
      })

      it("refuses a return with nothing received", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 1 }])

        const { status, data } = await close(id)

        expect(status).toEqual(400)
        expect(data).toMatchObject({
          type: "not_allowed",
          message: "Can't close a return with nothing received: cancel it",
        })
        expect((await getReturn(id)).status).toEqual("requested")
      })

      it("refuses a return that has everything", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 1 }])
        await receive(id, { items: [{ id: large.id, quantity: 1 }] })

        const { status, data } = await close(id)

        expect(status).toEqual(400)
        expect(data).toMatchObject({
          type: "not_allowed",
          message: "Can't close a return that was already received",
        })
      })

      it("refuses while the order has another change open, and changes nothing", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 2 }])
        await receive(id, { items: [{ id: large.id, quantity: 1 }] })
        await api.post(
          "/admin/order-edits",
          { order_id: order.id },
          adminHeaders
        )

        const { status, data } = await close(id)

        expect(status).toEqual(400)
        expect(data.message).toEqual(
          `Order (${order.id}) already has an existing active order change`
        )
        expect(await getReturn(id)).toMatchObject({
          status: "partially_received",
          items: [{ quantity: 2, received_quantity: 1 }],
        })
      })

      it("leaves everything as it was when it fails half way", async () => {
        const id = await requestReturn([
          { id: large.id, quantity: 2 },
          { id: small.id, quantity: 1 },
        ])
        await receive(id, { items: [{ id: large.id, quantity: 1 }] })
        const before = await getReturn(id)
        const failing = jest
          .spyOn(getContainer().resolve(Modules.ORDER), "updateReturns")
          .mockRejectedValueOnce(new Error("down"))

        expect((await close(id)).status).toEqual(500)
        failing.mockRestore()

        const after = await getReturn(id)
        expect(after.status).toEqual("partially_received")
        expect(after.items).toHaveLength(2)
        expect(after.items).toEqual(
          expect.arrayContaining(
            before.items.map(({ updated_at, ...item }) =>
              expect.objectContaining(item)
            )
          )
        )
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 1,
          return_received_quantity: 1,
        })

        // It closes the next time.
        expect((await close(id)).status).toEqual(200)
      })

      it("answers 404 for a return that doesn't exist", async () => {
        const { status, data } = await close("return_none")

        expect(status).toEqual(404)
        expect(data.message).toEqual("Return id not found: return_none")
      })
    })
  },
})
