import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ClaimReason, ClaimType, Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { setupTaxStructure } from "../../../modules/__tests__/fixtures"
import { createSentOrder, sendOrderItems } from "../fixtures/order"

jest.setTimeout(300000)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let order
    let large
    let small
    let inventoryItem
    let location
    let shippingOption

    beforeAll(async () => {
      const container = getContainer()

      await setupTaxStructure(container.resolve(Modules.TAX))
      await createAdminUser(dbConnection, adminHeaders, container)
      ;({ order, large, small, inventoryItem, location, shippingOption } =
        await createSentOrder({ api, container }))

      await dbUtils.snapshot()
    })

    const post = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data

    const attempt = async (path: string, body = {}) =>
      await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)

    /** Reserved for what an exchange or claim sends, or for the order's own. */
    const getReservations = async ({ ofOrder = false } = {}) => {
      const own = order.items.map((i) => i.id)
      const { reservations } = (
        await api.get(
          `/admin/reservations?inventory_item_id[]=${inventoryItem.id}`,
          adminHeaders
        )
      ).data

      return reservations
        .filter((r) => own.includes(r.line_item_id) === ofOrder)
        .map((r) => r.quantity)
    }

    const setStock = async (stocked_quantity: number) =>
      await post(
        `inventory-items/${inventoryItem.id}/location-levels/${location.id}`,
        { stocked_quantity }
      )

    const getItem = async (id: string) =>
      (
        await api.get(`/admin/orders/${order.id}`, adminHeaders)
      ).data.order.items.find((i) => i.id === id)

    const getReturn = async (id: string) =>
      (
        await api.get(
          `/admin/returns/${id}?fields=id,status,canceled_at,*items,*fulfillments,*fulfillments.items`,
          adminHeaders
        )
      ).data.return

    /** What the order owes, and what its payment collection asks for. */
    const getMoney = async () => {
      const { summary, payment_collections } = (
        await api.get(
          `/admin/orders/${order.id}?fields=*summary,*payment_collections`,
          adminHeaders
        )
      ).data.order

      return {
        owed: summary.pending_difference,
        asked: payment_collections.find((c) => c.status === "not_paid")?.amount,
      }
    }

    const getEarlierReservations = async () =>
      (await getReservations({ ofOrder: true })).reduce((a, b) => a + b, 0)

    /** A second place that sells for the order's channel, with stock of `itemId`. */
    const stockElsewhere = async (itemId: string, stocked_quantity: number) => {
      const { stock_location: other } = await post("stock-locations", {
        name: "second",
      })
      const { sales_channel_id } = (
        await api.get(
          `/admin/orders/${order.id}?fields=sales_channel_id`,
          adminHeaders
        )
      ).data.order
      await post(`stock-locations/${other.id}/sales-channels`, {
        add: [sales_channel_id],
      })
      await post(`inventory-items/${itemId}/location-levels`, {
        location_id: other.id,
        stocked_quantity,
      })

      return other
    }

    const SHIPPING = () => ({ shipping_option_id: shippingOption.id })

    /** Two large come back, and two small go out in their place. */
    const begin = async (
      kind: "exchanges" | "claims",
      { inbound = false, outbound = false, backorder = false } = {}
    ) => {
      const isClaim = kind === "claims"
      const id = (
        await post(kind, {
          order_id: order.id,
          ...(isClaim ? { type: ClaimType.REPLACE } : {}),
        })
      )[isClaim ? "claim" : "exchange"].id

      if (isClaim) {
        await post(`claims/${id}/claim-items`, {
          items: [
            {
              id: large.id,
              quantity: 2,
              reason: ClaimReason.PRODUCTION_FAILURE,
            },
          ],
        })
      }
      const returned = await post(`${kind}/${id}/inbound/items`, {
        location_id: location.id,
        items: [{ id: large.id, quantity: 2 }],
      })
      await post(`${kind}/${id}/outbound/items`, {
        items: [
          {
            variant_id: small.variant_id,
            quantity: 2,
            ...(backorder ? { allow_backorder: true } : {}),
          },
        ],
      })
      if (inbound) {
        await post(`${kind}/${id}/inbound/shipping-method`, SHIPPING())
      }
      if (outbound) {
        await post(`${kind}/${id}/outbound/shipping-method`, SHIPPING())
      }

      return { id, returnId: returned.return.id }
    }

    describe.each(["exchanges", "claims"] as const)("%s", (kind) => {
      it("sends back only the units that are returned", async () => {
        const { id, returnId } = await begin(kind, { inbound: true })
        await post(`${kind}/${id}/request`)

        const { fulfillments } = await getReturn(returnId)

        expect(fulfillments).toHaveLength(1)
        expect(fulfillments[0].items).toEqual([
          expect.objectContaining({
            line_item_id: large.id,
            quantity: 2,
            title: large.variant_title,
            sku: large.variant_sku,
          }),
        ])
      })

      it.each([
        ["without a shipping method", false],
        ["with a shipping method", true],
      ])("reserves what goes out once, %s", async (_, outbound) => {
        const { id } = await begin(kind, { outbound })
        expect(await getReservations()).toEqual([])

        await post(`${kind}/${id}/request`)

        expect(await getReservations()).toEqual([2])
      })

      it("is refused without the stock for what goes out, changes nothing, and goes through once there is", async () => {
        const { id, returnId } = await begin(kind)
        await setStock(0)

        const { status, data } = await attempt(`${kind}/${id}/request`)

        expect(status).toEqual(400)
        expect(data.message).toEqual(
          'Not enough stock of "Test product (small)" in one location: 2 needed, 0 free at test location'
        )
        expect(await getReservations()).toEqual([])
        expect((await getReturn(returnId)).status).toEqual("open")
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          written_off_quantity: 0,
        })

        await setStock(10)
        await post(`${kind}/${id}/request`)

        expect(await getReservations()).toEqual([2])
        expect((await getReturn(returnId)).status).toEqual("requested")
        expect((await getItem(large.id)).detail.return_requested_quantity).toBe(
          2
        )
      })

      it.each([
        ["without a shipping method", false],
        ["with a shipping method", true],
      ])(
        "reserves at the place that has the stock, %s",
        async (_, outbound) => {
          const other = await stockElsewhere(inventoryItem.id, 10)
          // Only what the order itself has reserved is left here.
          await setStock(await getEarlierReservations())
          const { id } = await begin(kind, { outbound })

          const { status } = await attempt(`${kind}/${id}/request`)

          expect(status).toEqual(200)
          const { reservations } = (
            await api.get(
              `/admin/reservations?location_id[]=${other.id}`,
              adminHeaders
            )
          ).data
          expect(reservations.map((r) => r.quantity)).toEqual([2])
        }
      )

      describe("with one free in each of two places", () => {
        const refused = [
          400,
          'Not enough stock of "Test product (small)" in one location: 2 needed, 1 free at test location, 1 free at second',
        ]
        const send = async (id: string, quantity: number) => {
          const { status, data } = await attempt(
            `${kind}/${id}/outbound/items`,
            { items: [{ variant_id: small.variant_id, quantity }] }
          )
          const actions = data.order_preview?.items
            .flatMap((i) => i.actions ?? [])
            .filter((a) => a.action === "ITEM_ADD")

          return { said: [status, data.message], actions }
        }
        const getPlaces = async () => {
          const own = order.items.map((i) => i.id)
          const { reservations } = (
            await api.get(
              `/admin/reservations?inventory_item_id[]=${inventoryItem.id}`,
              adminHeaders
            )
          ).data
          const quantitiesAt = (isFirst: boolean) =>
            reservations
              .filter((r) => !own.includes(r.line_item_id))
              .filter((r) => (r.location_id === location.id) === isFirst)
              .map((r) => r.quantity)
              .sort()

          return { first: quantitiesAt(true), second: quantitiesAt(false) }
        }
        const setFree = async (first: number, inSecond: number) => {
          await setStock((await getEarlierReservations()) + first)
          await post(
            `inventory-items/${inventoryItem.id}/location-levels/${second.id}`,
            { stocked_quantity: inSecond }
          )
        }
        let second
        let id: string

        beforeEach(async () => {
          second = await stockElsewhere(inventoryItem.id, 1)
          await setStock((await getEarlierReservations()) + 1)
          const started = await post(kind, {
            order_id: order.id,
            ...(kind === "claims" ? { type: ClaimType.REPLACE } : {}),
          })
          id = (started.claim ?? started.exchange).id
          if (kind === "claims") {
            await post(`claims/${id}/claim-items`, {
              items: [
                {
                  id: large.id,
                  quantity: 2,
                  reason: ClaimReason.PRODUCTION_FAILURE,
                },
              ],
            })
          }
          await post(`${kind}/${id}/inbound/items`, {
            location_id: location.id,
            items: [{ id: large.id, quantity: 2 }],
          })
        })

        it("refuses two together when they are added, and says what is free where", async () => {
          expect((await send(id, 2)).said).toEqual(refused)
        })

        it("refuses one that is made two", async () => {
          const { said, actions } = await send(id, 1)
          expect(said).toEqual([200, undefined])

          const { status, data } = await attempt(
            `${kind}/${id}/outbound/items/${actions[0].id}`,
            { quantity: 2 }
          )

          expect([status, data.message]).toEqual(refused)
          expect(data.code).toEqual("insufficient_inventory")
        })

        it("takes one and one, reserved each in its place, and not a third", async () => {
          expect((await send(id, 1)).said).toEqual([200, undefined])
          expect((await send(id, 1)).said).toEqual([200, undefined])
          expect((await send(id, 1)).said).toEqual([
            400,
            'Not enough stock of "Test product (small)" in one location: 1 needed, 0 free at test location, 0 free at second',
          ])

          await post(`${kind}/${id}/request`)

          expect(await getPlaces()).toEqual({ first: [1], second: [1] })
        })

        it("leaves the place that has two for the two, whatever was added first", async () => {
          await setFree(2, 1)

          expect((await send(id, 1)).said).toEqual([200, undefined])
          expect((await send(id, 2)).said).toEqual([200, undefined])
          await post(`${kind}/${id}/request`)

          expect(await getPlaces()).toEqual({ first: [2], second: [1] })
        })

        it.each([
          [4, 3, { first: [2, 2], second: [3] }],
          [3, 4, { first: [3], second: [2, 2] }],
        ])(
          "fits three, two and two where %s and %s are free",
          async (first, inSecond, places) => {
            await setFree(first, inSecond)

            for (const quantity of [3, 2, 2]) {
              expect((await send(id, quantity)).said).toEqual([200, undefined])
            }
            await post(`${kind}/${id}/request`)

            expect(await getPlaces()).toEqual(places)
          }
        )

        it("keeps the stock for the ones that can't be backordered", async () => {
          await post(
            `products/${large.product_id}/variants/${large.variant_id}`,
            { allow_backorder: true }
          )
          await post(`${kind}/${id}/outbound/items`, {
            items: [{ variant_id: large.variant_id, quantity: 3 }],
          })

          expect((await send(id, 1)).said).toEqual([200, undefined])
          expect((await send(id, 1)).said).toEqual([200, undefined])
          await post(`${kind}/${id}/request`)

          expect(await getPlaces()).toEqual({ first: [1, 3], second: [1] })
        })

        it("doesn't refuse a product because another one ran short, until it is confirmed", async () => {
          const { inventory_item } = await post("inventory-items", {
            sku: "other",
          })
          await post(`inventory-items/${inventory_item.id}/location-levels`, {
            location_id: location.id,
            stocked_quantity: 10,
          })
          const { product } = await post("products", {
            title: "Other",
            status: "published",
            options: [{ title: "size", values: ["one"] }],
            variants: [
              {
                title: "one",
                options: { size: "one" },
                prices: [{ currency_code: "usd", amount: 10 }],
                inventory_items: [
                  {
                    inventory_item_id: inventory_item.id,
                    required_quantity: 1,
                  },
                ],
              },
            ],
          })
          expect((await send(id, 1)).said).toEqual([200, undefined])
          await setFree(0, 0)

          const added = await attempt(`${kind}/${id}/outbound/items`, {
            items: [{ variant_id: product.variants[0].id, quantity: 1 }],
          })
          expect(added.status).toEqual(200)
          const action = added.data.order_preview.items
            .filter((i) => i.variant_id === product.variants[0].id)
            .flatMap((i) => i.actions)
            .find((a) => a.action === "ITEM_ADD")
          const raised = await attempt(
            `${kind}/${id}/outbound/items/${action.id}`,
            { quantity: 2 }
          )
          expect(raised.status).toEqual(200)

          const { status, data } = await attempt(`${kind}/${id}/request`)
          expect([status, data.message]).toEqual([
            400,
            'Not enough stock of "Test product (small)" in one location: 1 needed, 0 free at test location, 0 free at second',
          ])
        })

        it("gives each its place in the order they were added when it has a shipping method", async () => {
          await setFree(2, 3)
          await send(id, 1)
          await send(id, 2)
          await post(`${kind}/${id}/outbound/shipping-method`, SHIPPING())

          await post(`${kind}/${id}/request`)

          // The first has room for the two only when it goes before the one.
          expect(await getPlaces()).toEqual({ first: [1], second: [2] })
        })

        it.each([
          ["allows backorders", { allow_backorder: true }, [3]],
          ["doesn't track its stock", { manage_inventory: false }, []],
        ])(
          "takes any quantity of a variant that %s",
          async (_, settings, reserved) => {
            await post(
              `products/${small.product_id}/variants/${small.variant_id}`,
              settings
            )

            const { said, actions } = await send(id, 2)
            expect(said).toEqual([200, undefined])
            const { status } = await attempt(
              `${kind}/${id}/outbound/items/${actions[0].id}`,
              { quantity: 3 }
            )
            expect(status).toEqual(200)
            expect((await attempt(`${kind}/${id}/request`)).status).toEqual(200)

            expect(await getReservations()).toEqual(reserved)
          }
        )

        it("leaves it to the confirmation once it has a shipping method", async () => {
          const { actions } = await send(id, 1)
          await post(`${kind}/${id}/outbound/shipping-method`, SHIPPING())

          const { status } = await attempt(
            `${kind}/${id}/outbound/items/${actions[0].id}`,
            { quantity: 2 }
          )
          expect(status).toEqual(200)
          expect((await send(id, 2)).said).toEqual([200, undefined])

          const confirmed = await attempt(`${kind}/${id}/request`)
          expect([confirmed.status, confirmed.data]).toEqual([
            400,
            {
              type: "not_allowed",
              message: expect.stringContaining(
                "Not enough stock available for item"
              ),
            },
          ])
          expect(await getReservations()).toEqual([])
        })

        it("adds up its lines when it is confirmed, once it has a shipping method", async () => {
          await post(`${kind}/${id}/outbound/shipping-method`, SHIPPING())
          await send(id, 2)
          await send(id, 2)

          // Enough for each line on its own, not for both.
          await setStock((await getEarlierReservations()) + 3)
          const refused = await attempt(`${kind}/${id}/request`)
          expect([refused.status, refused.data.message]).toEqual([
            400,
            expect.stringContaining("Not enough stock available for item"),
          ])
          expect(await getReservations()).toEqual([])

          await setStock((await getEarlierReservations()) + 4)
          expect((await attempt(`${kind}/${id}/request`)).status).toEqual(200)
          expect(await getReservations()).toEqual([2, 2])
        })

        it("lets the quantity go down when the stock is gone", async () => {
          await setStock((await getEarlierReservations()) + 3)
          const { actions } = await send(id, 3)
          await setStock(await getEarlierReservations())

          const { status } = await attempt(
            `${kind}/${id}/outbound/items/${actions[0].id}`,
            { quantity: 2 }
          )

          expect(status).toEqual(200)
        })
      })

      it("reserves two products that are kept in two places", async () => {
        const item = (await post("inventory-items", { sku: "elsewhere" }))
          .inventory_item
        const other = await stockElsewhere(item.id, 10)
        const { shipping_profiles } = (
          await api.get("/admin/shipping-profiles", adminHeaders)
        ).data
        const { product } = await post("products", {
          title: "Kept elsewhere",
          status: "published",
          shipping_profile_id: shipping_profiles[0].id,
          options: [{ title: "size", values: ["one"] }],
          variants: [
            {
              title: "one",
              options: { size: "one" },
              prices: [{ currency_code: "usd", amount: 10 }],
              inventory_items: [
                { inventory_item_id: item.id, required_quantity: 1 },
              ],
            },
          ],
        })
        const { id } = await begin(kind)
        await post(`${kind}/${id}/outbound/items`, {
          items: [{ variant_id: product.variants[0].id, quantity: 1 }],
        })

        const { status } = await attempt(`${kind}/${id}/request`)

        expect(status).toEqual(200)
        expect(await getReservations()).toEqual([2])
        const { reservations } = (
          await api.get(
            `/admin/reservations?location_id[]=${other.id}`,
            adminHeaders
          )
        ).data
        expect(reservations.map((r) => r.quantity)).toEqual([1])
      })

      it.each([
        ["without a shipping method", false],
        ["with a shipping method", true],
      ])("confirmed twice at once, is made once, %s", async (_, outbound) => {
        await setStock(100)
        const { id, returnId } = await begin(kind, { outbound })

        const answers = await Promise.all([
          attempt(`${kind}/${id}/request`),
          attempt(`${kind}/${id}/request`),
        ])

        expect(answers.map((a) => a.status).sort()).toEqual([200, 400])
        expect(await getReservations()).toEqual([2])
        expect((await getReturn(returnId)).items).toHaveLength(1)
        expect((await getItem(large.id)).detail.return_requested_quantity).toBe(
          2
        )
      })

      it.each([0, 50, 150])(
        "canceled twice, %s ms apart, is canceled once",
        async (apart) => {
          await setStock(100)
          const { id } = await begin(kind)
          await post(`${kind}/${id}/request`)

          const answers = await Promise.all([
            attempt(`${kind}/${id}/cancel`),
            new Promise((resolve) => setTimeout(resolve, apart)).then(() =>
              attempt(`${kind}/${id}/cancel`)
            ),
          ])

          expect(answers.map((a) => a.status).sort()).toEqual([200, 400])
          expect(await getReservations()).toEqual([])
          expect((await getItem(large.id)).detail).toMatchObject({
            return_requested_quantity: 0,
            written_off_quantity: 0,
          })
          const { inventory_levels } = (
            await api.get(
              `/admin/inventory-items/${inventoryItem.id}/location-levels?location_id[]=${location.id}`,
              adminHeaders
            )
          ).data
          expect(inventory_levels[0].reserved_quantity).toEqual(
            await getEarlierReservations()
          )
        }
      )

      it("canceled, asks to be paid what the order owes again", async () => {
        const before = await getMoney()
        const { id } = await begin(kind, { outbound: true })
        await post(`${kind}/${id}/request`)
        const made = await getMoney()
        expect(made.owed).not.toEqual(before.owed)
        expect(made.asked).toEqual(made.owed)

        await post(`${kind}/${id}/cancel`)

        expect(await getMoney()).toEqual({
          owed: before.owed,
          asked: before.owed,
        })
      })

      it("canceled, lets go of the stock and of the units that were coming back", async () => {
        const { id, returnId } = await begin(kind)
        await post(`${kind}/${id}/request`)
        expect((await getItem(large.id)).detail.return_requested_quantity).toBe(
          2
        )

        await post(`${kind}/${id}/cancel`)

        expect(await getReservations()).toEqual([])
        expect(await getReturn(returnId)).toMatchObject({
          status: "canceled",
          canceled_at: expect.any(String),
        })
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          written_off_quantity: 0,
        })
      })

      it("is canceled after its return was", async () => {
        const { id, returnId } = await begin(kind)
        await post(`${kind}/${id}/request`)
        await post(`returns/${returnId}/cancel`)

        await post(`${kind}/${id}/cancel`)

        expect(await getReservations()).toEqual([])
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          written_off_quantity: 0,
        })
      })

      it("isn't canceled once something came back, and changes nothing", async () => {
        const { id, returnId } = await begin(kind)
        await post(`${kind}/${id}/request`)
        await post(`returns/${returnId}/receive`)
        await post(`returns/${returnId}/receive-items`, {
          items: [{ id: large.id, quantity: 1 }],
        })
        await post(`returns/${returnId}/receive/confirm`)

        const { status, data } = await attempt(`${kind}/${id}/cancel`)

        expect(status).toEqual(400)
        expect(data.message).toEqual(
          "Can't cancel a return which has returned items"
        )
        expect(await getReservations()).toEqual([2])
        expect((await getReturn(returnId)).status).toEqual("partially_received")
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 1,
          return_received_quantity: 1,
        })
        const [entity] =
          kind === "claims"
            ? (await api.get(`/admin/claims?id=${id}`, adminHeaders)).data
                .claims
            : (await api.get(`/admin/exchanges?id=${id}`, adminHeaders)).data
                .exchanges
        expect(entity.canceled_at).toBeNull()
      })

      it("isn't canceled once what goes out was prepared, and changes nothing", async () => {
        const { id, returnId } = await begin(kind, { outbound: true })
        await post(`${kind}/${id}/request`)
        const added = (
          await api.get(`/admin/orders/${order.id}`, adminHeaders)
        ).data.order.items.find(
          (i) => !order.items.some((own) => own.id === i.id)
        )
        await sendOrderItems({
          api,
          orderId: order.id,
          items: [{ id: added.id, quantity: 2 }],
        })

        const { status, data } = await attempt(`${kind}/${id}/cancel`)

        expect(status).toEqual(400)
        expect(data.message).toEqual(
          `Cannot remove fulfilled item: Item ${added.id}.`
        )
        expect((await getReturn(returnId)).status).toEqual("requested")
        expect((await getItem(large.id)).detail.return_requested_quantity).toBe(
          2
        )
      })
    })

    it("an exchange whose return is closed with part of it owes the units that never came", async () => {
      const { id, returnId } = await begin("exchanges")
      await post(`exchanges/${id}/request`)
      const { owed } = await getMoney()

      await post(`returns/${returnId}/receive`)
      await post(`returns/${returnId}/receive-items`, {
        items: [{ id: large.id, quantity: 1 }],
      })
      await post(`returns/${returnId}/receive/confirm`)
      expect((await getMoney()).owed).toEqual(owed)

      await post(`returns/${returnId}/close`)

      // The two new ones still go out, and the one kept is paid: 100, and 6 of tax.
      expect(await getMoney()).toEqual({ owed: owed + 106, asked: owed + 106 })
      expect(await getReservations()).toEqual([2])
      expect(await getReturn(returnId)).toMatchObject({
        status: "received",
        items: [{ quantity: 1, received_quantity: 1 }],
      })
      expect((await getItem(large.id)).detail).toMatchObject({
        return_requested_quantity: 0,
        return_received_quantity: 1,
      })
    })

    it.each(["exchanges", "claims"] as const)(
      "%s: with the new product sent and the return lost, the return is closed and the rest stays",
      async (kind) => {
        const { id, returnId } = await begin(kind, {
          inbound: true,
          outbound: true,
        })
        await post(`${kind}/${id}/request`)
        const getAdded = async () =>
          (
            await api.get(`/admin/orders/${order.id}`, adminHeaders)
          ).data.order.items.find(
            (i) => !order.items.some((own) => own.id === i.id)
          )
        await sendOrderItems({
          api,
          orderId: order.id,
          items: [{ id: (await getAdded()).id, quantity: 2 }],
        })
        const [{ id: fulfillmentId }] = (await getReturn(returnId)).fulfillments
        await post(`fulfillments/${fulfillmentId}/shipment`, { labels: [] })
        const { owed } = await getMoney()
        const sent = await getAdded()
        expect((await attempt(`${kind}/${id}/cancel`)).status).toEqual(400)
        expect((await attempt(`returns/${returnId}/cancel`)).status).toEqual(
          400
        )

        await post(`returns/${returnId}/close`)

        expect(await getReturn(returnId)).toMatchObject({
          status: "canceled",
          canceled_at: expect.any(String),
          items: [{ item_id: large.id, quantity: 2, received_quantity: 0 }],
          fulfillments: [{ shipped_at: expect.any(String), canceled_at: null }],
        })
        const after = await getAdded()
        expect(after.quantity).toEqual(2)
        expect(after.detail.shipped_quantity).toEqual(
          sent.detail.shipped_quantity
        )
        const isClaim = kind === "claims"
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          return_received_quantity: 0,
          written_off_quantity: isClaim ? 2 : 0,
        })
        const money = await getMoney()
        expect(money.asked).toEqual(money.owed)
        // Coming back credited the two: they are owed again, 100 each and 6 of tax.
        // For a claim too, as when its return is canceled.
        expect(money.owed - owed).toBeCloseTo(212)
        const entity = (await api.get(`/admin/${kind}?id=${id}`, adminHeaders))
          .data[kind][0]
        expect(entity.canceled_at).toBeNull()

        // An exchange's units can be asked back again; a claim's stay with the customer.
        const { id: again } = (
          await post("returns", {
            order_id: order.id,
            location_id: location.id,
          })
        ).return
        const answers = [] as number[]
        for (const quantity of [isClaim ? 2 : 4, isClaim ? 1 : 3]) {
          answers.push(
            (
              await attempt(`returns/${again}/request-items`, {
                items: [{ id: large.id, quantity }],
              })
            ).status
          )
        }
        expect(answers).toEqual([400, 200])
      }
    )

    it("cancels a claim that returns and sends nothing, whatever else the order has", async () => {
      const other = (
        await post("returns", { order_id: order.id, location_id: location.id })
      ).return
      await post(`returns/${other.id}/request-items`, {
        items: [{ id: small.id, quantity: 2 }],
      })
      await post(`returns/${other.id}/request`)
      await post(`returns/${other.id}/receive`)
      await post(`returns/${other.id}/receive-items`, {
        items: [{ id: small.id, quantity: 1 }],
      })
      await post(`returns/${other.id}/receive/confirm`)
      const reserved = await getReservations({ ofOrder: true })
      const { id } = (
        await post("claims", { order_id: order.id, type: ClaimType.REFUND })
      ).claim
      await post(`claims/${id}/claim-items`, {
        items: [
          { id: large.id, quantity: 1, reason: ClaimReason.PRODUCTION_FAILURE },
        ],
      })
      await post(`claims/${id}/request`)

      await post(`claims/${id}/cancel`)

      expect(reserved.length).toBeGreaterThan(0)
      expect(await getReservations({ ofOrder: true })).toEqual(reserved)
      expect((await getReturn(other.id)).status).toEqual("partially_received")
      expect((await getItem(large.id)).detail.written_off_quantity).toBe(0)
    })

    it("a paid order reads as paid again once a claim that returns nothing is canceled", async () => {
      const read = async (fields = "") =>
        (await api.get(`/admin/orders/${order.id}${fields}`, adminHeaders)).data
          .order
      const { payment_collections } = await read(
        "?fields=*payment_collections.payments"
      )
      await post(`payments/${payment_collections[0].payments[0].id}/capture`)
      expect((await read()).payment_status).toEqual("captured")
      const { id } = (
        await post("claims", { order_id: order.id, type: ClaimType.REPLACE })
      ).claim
      await post(`claims/${id}/claim-items`, {
        items: [
          { id: large.id, quantity: 2, reason: ClaimReason.PRODUCTION_FAILURE },
        ],
      })
      await post(`claims/${id}/outbound/items`, {
        items: [{ variant_id: small.variant_id, quantity: 3 }],
      })
      await post(`claims/${id}/request`)

      await post(`claims/${id}/cancel`)

      expect((await read()).payment_status).toEqual("captured")
    })

    it("an exchange reserves what was added knowing there is no stock", async () => {
      await setStock(0)
      const { id } = await begin("exchanges", { backorder: true })

      await post(`exchanges/${id}/request`)

      expect(await getReservations()).toEqual([2])
    })
  },
})
