import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ClaimReason,
  ClaimType,
  ContainerRegistrationKeys,
  Modules,
  OrderWorkflowEvents,
} from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { setupTaxStructure } from "../../../modules/__tests__/fixtures"
import { createSentOrder } from "../fixtures/order"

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

    const attempt = async (path: string, body = {}) =>
      await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)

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

    /** A unit costs 100, and 6 of tax. */
    const UNIT = 106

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

      it("says what is still to come in all the dashboard reads", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 3 }])
        await receive(id, {
          items: [{ id: large.id, quantity: 1 }],
          damaged: [{ id: large.id, quantity: 1 }],
        })
        const items = [
          expect.objectContaining({
            item_id: large.id,
            quantity: 3,
            received_quantity: 2,
          }),
        ]

        // The order's next step.
        const { returns } = (
          await api.get(
            `/admin/returns?order_id=${order.id}&status[]=requested&status[]=partially_received&fields=%2Breceived_at`,
            adminHeaders
          )
        ).data
        expect(returns).toEqual([
          expect.objectContaining({ id, status: "partially_received" }),
        ])

        // The receive form, and what it begins with.
        const read = await api.get(
          `/admin/returns/${id}?fields=*items.item,*items.item.variant,*items.item.variant.product`,
          adminHeaders
        )
        expect(read.data.return.items).toEqual(items)
        const begun = await api.post(
          `/admin/returns/${id}/receive`,
          {},
          adminHeaders
        )
        expect(begun.data.return.items).toEqual(items)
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

    describe("a return with no location", () => {
      const begin = async () => {
        const { id } = (
          await api.post("/admin/returns", { order_id: order.id }, adminHeaders)
        ).data.return
        await attempt(`returns/${id}/request-items`, {
          items: [{ id: large.id, quantity: 2 }],
        })
        await attempt(`returns/${id}/request`)

        return id
      }

      it("asks for one before what arrived is received, and takes it", async () => {
        const stock = await getStock()
        const id = await begin()

        const { response } = await receive(id, {
          items: [{ id: large.id, quantity: 1 }],
        }).catch((e) => e)

        expect(response.status).toEqual(400)
        expect(response.data.message).toEqual(
          "Set the location the return arrives at before receiving it"
        )
        expect(await getReturn(id)).toMatchObject({
          status: "requested",
          items: [{ received_quantity: 0 }],
        })

        await api.post(
          `/admin/returns/${id}`,
          { location_id: location.id },
          adminHeaders
        )
        expect((await attempt(`returns/${id}/receive/confirm`)).status).toEqual(
          200
        )
        expect(await getStock()).toEqual(stock + 1)
      })

      it("receives damaged units, which go nowhere", async () => {
        const id = await begin()

        await receive(id, { damaged: [{ id: large.id, quantity: 1 }] })

        expect((await getReturn(id)).status).toEqual("partially_received")
      })
    })

    describe("units a claim wrote off", () => {
      const claim = async (
        quantity: number,
        askedBack = 0
      ): Promise<{ id: string; returnId?: string }> => {
        const { id } = (
          await attempt("claims", {
            order_id: order.id,
            type: ClaimType.REFUND,
          })
        ).data.claim
        await attempt(`claims/${id}/claim-items`, {
          items: [
            { id: large.id, quantity, reason: ClaimReason.PRODUCTION_FAILURE },
          ],
        })
        const returnId = askedBack
          ? (
              await attempt(`claims/${id}/inbound/items`, {
                location_id: location.id,
                items: [{ id: large.id, quantity: askedBack }],
              })
            ).data.return.id
          : undefined
        const { status, data } = await attempt(`claims/${id}/request`)
        expect([status, data.message]).toEqual([200, undefined])

        return { id, returnId }
      }

      /** How many large ones a return is still made for. */
      const getLeft = async () => {
        for (let quantity = 3; quantity > 0; quantity--) {
          const { id } = (
            await attempt("returns", {
              order_id: order.id,
              location_id: location.id,
            })
          ).data.return
          const { status } = await attempt(`returns/${id}/request-items`, {
            items: [{ id: large.id, quantity }],
          })
          await api.delete(`/admin/returns/${id}/request`, adminHeaders)
          if (status === 200) {
            return quantity
          }
        }
        return 0
      }

      it("never come back when it didn't ask for them", async () => {
        const before = await getMoney()
        await claim(1)
        expect(await getLeft()).toEqual(2)

        const id = await requestReturn([{ id: large.id, quantity: 2 }])
        expect(await getLeft()).toEqual(0)

        await receive(id, { items: [{ id: large.id, quantity: 2 }] })
        expect(await getLeft()).toEqual(0)
        // The two that came back. The claim's own money is given by hand.
        const { owed, asked } = await getMoney()
        expect(before.owed - owed).toBeCloseTo(2 * UNIT)
        expect(asked).toEqual(owed)
      })

      it("don't block the rest when it got them back", async () => {
        const { returnId } = await claim(2, 2)
        expect(await getLeft()).toEqual(1)

        await receive(returnId!, {
          items: [{ id: large.id, quantity: 1 }],
          damaged: [{ id: large.id, quantity: 1 }],
        })
        expect(await getLeft()).toEqual(1)
      })

      it("stay with the customer when its return is closed without them", async () => {
        const { returnId } = await claim(2, 2)
        await receive(returnId!, { items: [{ id: large.id, quantity: 1 }] })
        await attempt(`returns/${returnId}/close`)

        expect(await getLeft()).toEqual(1)
      })

      it("stay with the customer when its return is canceled, and are free when it is", async () => {
        const { id, returnId } = await claim(2, 2)
        await attempt(`returns/${returnId}/cancel`)
        expect(await getLeft()).toEqual(1)

        await attempt(`claims/${id}/cancel`)
        expect(await getLeft()).toEqual(3)
      })

      it("add up over two claims of the same line, whatever each asked back", async () => {
        const first = await claim(1)
        // This one asks back a unit more than it wrote off.
        const second = await claim(1, 2)

        // One stays with the customer, two are on their way.
        expect(await getLeft()).toEqual(0)

        await attempt(`claims/${first.id}/cancel`)
        expect(await getLeft()).toEqual(1)

        await claim(1)
        expect(await getLeft()).toEqual(0)
        await attempt(`claims/${second.id}/cancel`)
        expect(await getLeft()).toEqual(2)
      })

      it("are told apart by what the dashboard reads of the claims", async () => {
        await claim(1)
        const { returnId } = await claim(2, 2)
        await attempt(`returns/${returnId}/cancel`)

        const { claims } = (
          await api.get(
            `/admin/claims?order_id=${order.id}&fields=id,canceled_at,*claim_items,return.canceled_at,*return.items`,
            adminHeaders
          )
        ).data

        expect(claims).toHaveLength(2)
        expect(claims.find((c) => !c.return)).toMatchObject({
          canceled_at: null,
          claim_items: [{ item_id: large.id, quantity: 1 }],
        })
        expect(claims.find((c) => c.return)).toMatchObject({
          canceled_at: null,
          claim_items: [{ item_id: large.id, quantity: 2 }],
          return: {
            canceled_at: expect.any(String),
            items: [{ item_id: large.id, quantity: 2 }],
          },
        })
      })

      describe("and units a return got back, or waits for", () => {
        /** The most large ones another claim still takes. */
        const getClaimable = async () => {
          for (let quantity = 3; quantity > 0; quantity--) {
            const { id } = (
              await attempt("claims", {
                order_id: order.id,
                type: ClaimType.REFUND,
              })
            ).data.claim
            const { status } = await attempt(`claims/${id}/claim-items`, {
              items: [
                {
                  id: large.id,
                  quantity,
                  reason: ClaimReason.PRODUCTION_FAILURE,
                },
              ],
            })
            await api.delete(`/admin/claims/${id}/request`, adminHeaders)
            if (status === 200) {
              return quantity
            }
          }
          return 0
        }

        it("a claim can't take one that already came back, and its money is given once", async () => {
          expect(await getClaimable()).toEqual(3)
          const id = await requestReturn([{ id: large.id, quantity: 3 }])
          await receive(id, { items: [{ id: large.id, quantity: 3 }] })
          const before = await getMoney()

          const { id: claimId } = (
            await attempt("claims", {
              order_id: order.id,
              type: ClaimType.REFUND,
            })
          ).data.claim
          const { status, data } = await attempt(
            `claims/${claimId}/claim-items`,
            {
              items: [
                {
                  id: large.id,
                  quantity: 1,
                  reason: ClaimReason.PRODUCTION_FAILURE,
                },
              ],
            }
          )

          expect([status, data.message]).toEqual([
            400,
            "Cannot claim more items than what was ordered.",
          ])
          expect((await attempt(`claims/${claimId}/request`)).status).toEqual(
            400
          )
          expect(await getMoney()).toEqual(before)
          expect((await getItem(large.id)).detail).toMatchObject({
            return_received_quantity: 3,
            written_off_quantity: 0,
          })
        })

        it("counts those on their way, back and damaged, and lets go of the ones that never come", async () => {
          const id = await requestReturn([{ id: large.id, quantity: 2 }])
          expect(await getClaimable()).toEqual(1)

          await receive(id, { damaged: [{ id: large.id, quantity: 1 }] })
          expect(await getClaimable()).toEqual(1)

          await attempt(`returns/${id}/close`)
          expect(await getClaimable()).toEqual(2)
        })

        it("is free again when the return is canceled", async () => {
          const id = await requestReturn([{ id: large.id, quantity: 3 }])
          expect(await getClaimable()).toEqual(0)

          await attempt(`returns/${id}/cancel`)
          expect(await getClaimable()).toEqual(3)
        })

        it("a claim still asks back what it takes, beside a unit that came back", async () => {
          const id = await requestReturn([{ id: large.id, quantity: 1 }])
          await receive(id, { items: [{ id: large.id, quantity: 1 }] })

          const { returnId } = await claim(1, 1)
          expect(await getClaimable()).toEqual(1)
          await receive(returnId!, { items: [{ id: large.id, quantity: 1 }] })
          expect(await getClaimable()).toEqual(1)

          await claim(1)
          expect(await getClaimable()).toEqual(0)
        })
      })

      it("can't be asked back by another claim", async () => {
        await claim(2)
        const { id } = (
          await attempt("claims", {
            order_id: order.id,
            type: ClaimType.REFUND,
          })
        ).data.claim
        await attempt(`claims/${id}/claim-items`, {
          items: [
            {
              id: large.id,
              quantity: 1,
              reason: ClaimReason.PRODUCTION_FAILURE,
            },
          ],
        })

        const { status } = await attempt(`claims/${id}/inbound/items`, {
          location_id: location.id,
          items: [{ id: large.id, quantity: 2 }],
        })

        expect(status).toEqual(400)
      })
    })

    describe("two at once", () => {
      const statuses = (answers: { status: number }[]) =>
        answers.map(({ status }) => status).sort()

      it("a return confirmed twice is made once", async () => {
        const { id } = (
          await attempt("returns", {
            order_id: order.id,
            location_id: location.id,
          })
        ).data.return
        await attempt(`returns/${id}/request-items`, {
          items: [{ id: large.id, quantity: 1 }],
        })

        const answers = await Promise.all([
          attempt(`returns/${id}/request`),
          attempt(`returns/${id}/request`),
        ])

        expect(statuses(answers)).toEqual([200, 400])
        expect((await getReturn(id)).items).toHaveLength(1)
        expect((await getItem(large.id)).detail.return_requested_quantity).toBe(
          1
        )
      })

      it.each([0, 50, 150])(
        "a receipt confirmed twice, %s ms apart, is counted once",
        async (apart) => {
          const stock = await getStock()
          const before = await getMoney()
          const id = await requestReturn([{ id: large.id, quantity: 3 }])
          await attempt(`returns/${id}/receive`)
          await attempt(`returns/${id}/receive-items`, {
            items: [{ id: large.id, quantity: 1 }],
          })

          const answers = await Promise.all([
            attempt(`returns/${id}/receive/confirm`),
            new Promise((resolve) => setTimeout(resolve, apart)).then(() =>
              attempt(`returns/${id}/receive/confirm`)
            ),
          ])

          expect(statuses(answers)).toEqual([200, 400])
          expect(await getStock()).toEqual(stock + 1)
          // All three are on their way or back.
          expect(before.owed - (await getMoney()).owed).toBeCloseTo(3 * UNIT)
          expect((await getItem(large.id)).detail).toMatchObject({
            return_requested_quantity: 2,
            return_received_quantity: 1,
          })
        }
      )

      it("a return canceled twice is canceled once", async () => {
        await requestReturn([{ id: large.id, quantity: 1 }])
        const id = await requestReturn([{ id: large.id, quantity: 1 }])

        const answers = await Promise.all([
          attempt(`returns/${id}/cancel`),
          attempt(`returns/${id}/cancel`),
        ])

        expect(statuses(answers)).toEqual([200, 400])
        // The other return's unit is still on its way.
        expect((await getItem(large.id)).detail.return_requested_quantity).toBe(
          1
        )
      })

      it("a return closed three times is closed once", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 3 }])
        await receive(id, { items: [{ id: large.id, quantity: 1 }] })

        const answers = await Promise.all([
          attempt(`returns/${id}/close`),
          attempt(`returns/${id}/close`),
          attempt(`returns/${id}/close`),
        ])

        expect(statuses(answers)).toEqual([200, 400, 400])
        expect((await getItem(large.id)).detail).toMatchObject({
          return_requested_quantity: 0,
          return_received_quantity: 1,
        })
      })

      it.each([0, 40, 100])(
        "a return closed %s ms into a receipt loses nothing that arrived",
        async (apart) => {
          const stock = await getStock()
          const id = await requestReturn([{ id: large.id, quantity: 3 }])
          await receive(id, { items: [{ id: large.id, quantity: 1 }] })
          await attempt(`returns/${id}/receive`)
          await attempt(`returns/${id}/receive-items`, {
            items: [{ id: large.id, quantity: 1 }],
          })

          const [received] = await Promise.all([
            attempt(`returns/${id}/receive/confirm`),
            new Promise((resolve) => setTimeout(resolve, apart)).then(() =>
              attempt(`returns/${id}/close`)
            ),
          ])

          expect(received.status).toEqual(200)
          expect(await getStock()).toEqual(stock + 2)
          const { items } = await getReturn(id)
          const { detail } = await getItem(large.id)
          expect(items[0].received_quantity).toEqual(2)
          expect(detail.return_received_quantity).toEqual(2)
          expect(detail.return_requested_quantity).toEqual(
            items[0].quantity - 2
          )
        }
      )

      it("goes through while a caller holds its own locks on the order", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 2 }])
        const locking = getContainer().resolve(Modules.LOCKING)

        await locking.execute(
          [`order-reversal:${order.id}`, `order-request:${order.id}`],
          async () => {
            await receive(id, { items: [{ id: large.id, quantity: 1 }] })
            expect((await attempt(`returns/${id}/close`)).status).toEqual(200)
          }
        )

        expect((await getReturn(id)).status).toEqual("received")
      })

      it("lets go of the order when it is refused, and when it fails", async () => {
        const locking = getContainer().resolve(Modules.LOCKING)
        const isFree = async () => {
          await locking.acquire(order.id)
          return await locking.release(order.id)
        }
        const id = await requestReturn([{ id: large.id, quantity: 2 }])

        expect((await attempt(`returns/${id}/close`)).status).toEqual(400)
        expect(await isFree()).toBe(true)

        const failing = jest
          .spyOn(getContainer().resolve(Modules.ORDER), "confirmOrderChange")
          .mockRejectedValueOnce(new Error("down"))
        const { response } = await receive(id, {
          items: [{ id: large.id, quantity: 1 }],
        }).catch((e) => e)
        failing.mockRestore()

        expect(response.status).toEqual(500)
        expect(await isFree()).toBe(true)
        expect((await attempt(`returns/${id}/receive/confirm`)).status).toEqual(
          200
        )
        expect(await isFree()).toBe(true)
      })

      it("says the order is busy when somebody has it for too long", async () => {
        const id = await requestReturn([{ id: large.id, quantity: 1 }])
        const locking = getContainer().resolve(Modules.LOCKING)
        await locking.acquire(order.id)

        const { status } = await attempt(`returns/${id}/cancel`)
        await locking.release(order.id)

        expect(status).toEqual(409)
        expect((await getReturn(id)).status).toEqual("requested")
      })
    })

    it("the order owes less by what is coming back, and only by what arrived once it is closed", async () => {
      const { owed } = await getMoney()
      const id = await requestReturn([
        { id: large.id, quantity: 3 },
        { id: small.id, quantity: 1 },
      ])
      const requested = await getMoney()
      expect(owed - requested.owed).toBeCloseTo(4 * UNIT)
      expect(requested.asked).toEqual(requested.owed)

      await receive(id, { items: [{ id: large.id, quantity: 1 }] })
      expect(await getMoney()).toEqual(requested)

      await receive(id, { damaged: [{ id: large.id, quantity: 1 }] })
      expect(await getMoney()).toEqual(requested)

      await attempt(`returns/${id}/close`)
      const closed = await getMoney()
      expect(owed - closed.owed).toBeCloseTo(2 * UNIT)
      expect(closed.asked).toEqual(closed.owed)
    })

    it("a canceled return asks to be paid without its shipping", async () => {
      const before = await getMoney()
      const { id } = (
        await attempt("returns", {
          order_id: order.id,
          location_id: location.id,
        })
      ).data.return
      await attempt(`returns/${id}/request-items`, {
        items: [{ id: large.id, quantity: 1 }],
      })
      await attempt(`returns/${id}/shipping-method`, {
        shipping_option_id: shippingOption.id,
      })
      await attempt(`returns/${id}/request`)
      const made = await getMoney()
      expect(made.owed).toBeGreaterThan(before.owed)
      const { fulfillments } = (
        await api.get(
          `/admin/returns/${id}?fields=id,*fulfillments`,
          adminHeaders
        )
      ).data.return
      await attempt(`fulfillments/${fulfillments[0].id}/cancel`)

      expect((await attempt(`returns/${id}/cancel`)).status).toEqual(200)

      expect(await getMoney()).toEqual({
        owed: before.owed,
        asked: before.owed,
      })
    })

    it("the preparation of units that don't ship isn't canceled once they came back", async () => {
      const { product } = (
        await attempt("products", {
          title: "Course",
          status: "published",
          options: [{ title: "kind", values: ["online"] }],
          variants: [
            {
              title: "online",
              options: { kind: "online" },
              manage_inventory: false,
              prices: [{ currency_code: "usd", amount: 10 }],
            },
          ],
        })
      ).data
      await attempt("order-edits", { order_id: order.id })
      await attempt(`order-edits/${order.id}/items`, {
        items: [{ variant_id: product.variants[0].id, quantity: 3 }],
      })
      await attempt(`order-edits/${order.id}/confirm`)
      const { items } = (
        await api.get(`/admin/orders/${order.id}`, adminHeaders)
      ).data.order
      const course = items.find((i) => i.variant_id === product.variants[0].id)
      const prepare = async (quantity: number) =>
        (
          await attempt(
            `orders/${order.id}/fulfillments?fields=*fulfillments`,
            {
              items: [{ id: course.id, quantity }],
              location_id: location.id,
            }
          )
        ).data.order.fulfillments
          .filter((f) => !f.shipped_at && !f.canceled_at)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .pop()
      const first = await prepare(2)
      const id = await requestReturn([{ id: course.id, quantity: 1 }])
      const cancel = async (fulfillment) =>
        await attempt(
          `orders/${order.id}/fulfillments/${fulfillment.id}/cancel`
        )

      const onItsWay = await cancel(first)
      expect(onItsWay.status).toEqual(400)
      expect(onItsWay.data.message).toEqual(
        "Cannot cancel a fulfillment whose items were returned"
      )
      await receive(id, { items: [{ id: course.id, quantity: 1 }] })
      expect((await cancel(first)).status).toEqual(400)
      expect((await getItem(course.id)).detail).toMatchObject({
        fulfilled_quantity: 2,
        return_received_quantity: 1,
      })

      // Another one, with none of its units back, still is.
      const second = await prepare(1)
      const { status, data } = await cancel(second)
      expect([status, data.message]).toEqual([200, undefined])
    })

    describe("the preparation of units that don't ship, made of several pieces", () => {
      const add = async (pieces: number[]) => {
        const inventory_items: any[] = []
        for (const [i, required_quantity] of pieces.entries()) {
          const { inventory_item } = (
            await attempt("inventory-items", {
              sku: `piece-${i}`,
              requires_shipping: false,
            })
          ).data
          await attempt(
            `inventory-items/${inventory_item.id}/location-levels`,
            {
              location_id: location.id,
              stocked_quantity: 100,
            }
          )
          inventory_items.push({
            inventory_item_id: inventory_item.id,
            required_quantity,
          })
        }
        // With no shipping profile it doesn't ship.
        const { product } = (
          await attempt("products", {
            title: "Voucher",
            status: "published",
            options: [{ title: "kind", values: ["paper"] }],
            variants: [
              {
                title: "paper",
                options: { kind: "paper" },
                prices: [{ currency_code: "usd", amount: 10 }],
                inventory_items,
              },
            ],
          })
        ).data
        await attempt("order-edits", { order_id: order.id })
        await attempt(`order-edits/${order.id}/items`, {
          items: [{ variant_id: product.variants[0].id, quantity: 3 }],
        })
        await attempt(`order-edits/${order.id}/confirm`)
        const { items } = (
          await api.get(`/admin/orders/${order.id}`, adminHeaders)
        ).data.order

        return items.find((i) => i.variant_id === product.variants[0].id)
      }
      const prepare = async (id: string, quantity: number) => {
        const { status, data } = await attempt(
          `orders/${order.id}/fulfillments?fields=*fulfillments`,
          { items: [{ id, quantity }], location_id: location.id }
        )
        expect(status).toEqual(200)

        return data.order.fulfillments
          .filter((f) => !f.shipped_at && !f.canceled_at)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .pop()
      }
      const cancel = async (fulfillment) => {
        const { status, data } = await attempt(
          `orders/${order.id}/fulfillments/${fulfillment.id}/cancel`
        )

        return [status, data.message]
      }
      const getReserved = async (id: string) =>
        (
          await api.get(
            `/admin/reservations?line_item_id[]=${id}`,
            adminHeaders
          )
        ).data.reservations
          .map((r) => r.quantity)
          .sort()

      it.each([
        ["two of one", [2]],
        ["one of each of two", [1, 1]],
        ["one and three", [1, 3]],
      ])("is canceled while none came back: %s", async (_, pieces) => {
        const { id, requires_shipping } = await add(pieces)
        expect(requires_shipping).toBe(false)
        const reserved = await getReserved(id)
        expect(reserved).toEqual(pieces.map((n) => n * 3).sort())

        for (const quantity of [1, 2]) {
          expect(await cancel(await prepare(id, quantity))).toEqual([
            200,
            undefined,
          ])
          expect((await getItem(id)).detail.fulfilled_quantity).toEqual(0)
          expect(await getReserved(id)).toEqual(reserved)
        }
      })

      it.each([
        ["two of one", [2]],
        ["one of each of two", [1, 1]],
      ])("isn't once they did, but another is: %s", async (_, pieces) => {
        const { id } = await add(pieces)
        const first = await prepare(id, 1)
        const second = await prepare(id, 2)
        await requestReturn([{ id, quantity: 1 }])

        // Two prepared units cover the one that comes back; one is still there.
        expect(await cancel(second)).toEqual([200, undefined])
        expect(await cancel(first)).toEqual([
          400,
          "Cannot cancel a fulfillment whose items were returned",
        ])
        expect((await getItem(id)).detail).toMatchObject({
          fulfilled_quantity: 1,
          return_requested_quantity: 1,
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

      describe("whose parcel was sent back and never arrived", () => {
        const readReturn = async (id: string) =>
          (
            await api.get(
              `/admin/returns/${id}?fields=id,status,canceled_at,received_at,*items,*fulfillments`,
              adminHeaders
            )
          ).data.return

        /** Two large on their way back, with a shipment. */
        const requestShipped = async (quantity = 2) => {
          const { id } = (
            await api.post(
              "/admin/returns",
              { order_id: order.id, location_id: location.id },
              adminHeaders
            )
          ).data.return
          for (const [path, body] of [
            ["request-items", { items: [{ id: large.id, quantity }] }],
            ["shipping-method", { shipping_option_id: shippingOption.id }],
            ["request", {}],
          ] as const) {
            expect((await attempt(`returns/${id}/${path}`, body)).status).toBe(
              200
            )
          }
          const [{ id: fulfillmentId }] = (await readReturn(id)).fulfillments

          return { id, fulfillmentId }
        }

        const send = async (fulfillmentId: string) =>
          expect(
            (
              await attempt(`fulfillments/${fulfillmentId}/shipment`, {
                labels: [],
              })
            ).status
          ).toEqual(200)

        const requestLost = async () => {
          const { id, fulfillmentId } = await requestShipped()
          await send(fulfillmentId)

          return id
        }

        it("ends canceled, and its units can be asked back again", async () => {
          const emitted = jest.spyOn(
            getContainer().resolve(Modules.EVENT_BUS),
            "emit"
          )
          const id = await requestLost()
          // It has no other way out.
          expect((await attempt(`returns/${id}/cancel`)).status).toEqual(400)
          const before = await readReturn(id)
          const stock = await getStock()
          const { owed } = await getMoney()

          const response = await close(id, { no_notification: true })

          expect([response.status, response.data.message]).toEqual([
            200,
            undefined,
          ])
          expect(response.data.return).toMatchObject({ id, status: "canceled" })
          expect(response.data.order_preview.id).toEqual(order.id)

          const closed = await readReturn(id)
          expect(closed).toMatchObject({
            status: "canceled",
            canceled_at: expect.any(String),
            received_at: null,
          })
          // The same rows. Each reads its order line, which did change.
          const rows = ({ items }) => items.map(({ detail, ...row }) => row)
          expect(rows(closed)).toEqual(rows(before))
          expect(closed.fulfillments).toEqual(before.fulfillments)
          expect(closed.fulfillments[0]).toMatchObject({
            shipped_at: expect.any(String),
            canceled_at: null,
          })

          expect((await getItem(large.id)).detail).toMatchObject({
            return_requested_quantity: 0,
            return_received_quantity: 0,
            return_dismissed_quantity: 0,
          })
          expect(await getStock()).toEqual(stock)
          // The two kept are owed again. The shipping back was used.
          const money = await getMoney()
          expect(money.owed - owed).toBeCloseTo(2 * UNIT)
          expect(money.asked).toEqual(money.owed)

          expect(
            emitted.mock.calls
              .flat(2)
              .filter((e: any) => e?.name === OrderWorkflowEvents.RETURN_CLOSED)
              .map((e: any) => e.data)
          ).toEqual([
            { order_id: order.id, return_id: id, no_notification: true },
          ])
          emitted.mockRestore()

          await requestReturn([{ id: large.id, quantity: 3 }])
          const tooMany = await requestReturn([
            { id: large.id, quantity: 1 },
          ]).catch((e) => e.response)
          expect(tooMany.status).toEqual(400)
        })

        it("is closed once by two people at the same time", async () => {
          // Another one's unit stays on its way.
          await requestReturn([{ id: large.id, quantity: 1 }])
          const id = await requestLost()

          const answers = await Promise.all([close(id), close(id)])

          expect(answers.map(({ status }) => status).sort()).toEqual([200, 400])
          expect(
            (await getItem(large.id)).detail.return_requested_quantity
          ).toBe(1)
          expect((await close(id)).data.message).toEqual(
            `Return with id ${id} has been canceled.`
          )
        })

        it.each([0, 20, 40, 60, 80, 100])(
          "and a receipt begun %s ms into the closing: only one goes through",
          async (apart) => {
            const id = await requestLost()

            const [closed, begun] = await Promise.all([
              close(id),
              new Promise((resolve) => setTimeout(resolve, apart)).then(() =>
                attempt(`returns/${id}/receive`)
              ),
            ])

            expect([closed.status, begun.status].sort()).toEqual([200, 400])
            expect((await getReturn(id)).status).toEqual(
              closed.status === 200 ? "canceled" : "requested"
            )
            // Only a receipt that goes on keeps the order from being edited.
            const edit = await attempt("order-edits", { order_id: order.id })
            expect(edit.status).toEqual(closed.status)
          }
        )

        it("that arrives late is received with a new return", async () => {
          const stock = await getStock()
          const { owed } = await getMoney()
          const id = await requestLost()
          await close(id)

          const late = await attempt(`returns/${id}/receive`)

          expect(late.status).toEqual(400)
          expect(late.data.message).toEqual(
            `Return with id ${id} has been canceled.`
          )

          const again = await requestReturn([{ id: large.id, quantity: 2 }])
          await receive(again, { items: [{ id: large.id, quantity: 2 }] })

          expect((await getReturn(again)).status).toEqual("received")
          expect((await getReturn(id)).status).toEqual("canceled")
          expect(await getStock()).toEqual(stock + 2)
          // Two came back, and the first one's shipping is paid.
          const shipping = (
            await api.get(
              `/admin/orders/${order.id}?fields=shipping_total,*shipping_methods`,
              adminHeaders
            )
          ).data.order.shipping_methods.find((m) => m.detail?.return_id === id)
          expect(shipping).toBeDefined()
          expect((await getMoney()).owed - owed).toBeCloseTo(
            shipping.total - 2 * UNIT
          )
        })

        it("leaves everything as it was when it fails at the end", async () => {
          const id = await requestLost()
          const before = await readReturn(id)
          const money = await getMoney()
          const { detail } = await getItem(large.id)
          const orders = getContainer().resolve(Modules.ORDER) as any
          const updates = jest.spyOn(orders, "updateReturns")
          const failing = jest
            .spyOn(orders, "previewOrderChange")
            .mockRejectedValue(new Error("down"))

          const { status } = await close(id)
          const updated = updates.mock.calls.length
          updates.mockRestore()
          failing.mockRestore()

          expect(status).toEqual(500)
          // Done, and undone.
          expect(updated).toEqual(2)
          const { updated_at: _, ...rest } = await readReturn(id)
          const { updated_at: __, ...expected } = before
          expect(rest).toEqual(expected)
          expect(await getMoney()).toEqual(money)
          expect((await getItem(large.id)).detail).toMatchObject({
            return_requested_quantity: detail.return_requested_quantity,
            return_received_quantity: detail.return_received_quantity,
          })

          expect((await close(id)).status).toEqual(200)
        })

        it.each([
          ["wasn't sent", async () => {}],
          [
            "was canceled",
            async (fulfillmentId: string) => {
              await attempt(`fulfillments/${fulfillmentId}/cancel`)
            },
          ],
        ])(
          "is refused while its shipment %s: it can be canceled",
          async (_, act) => {
            const { id, fulfillmentId } = await requestShipped()
            await act(fulfillmentId)

            const { status, data } = await close(id)

            expect(status).toEqual(400)
            expect(data).toMatchObject({
              type: "not_allowed",
              message: "Can't close a return with nothing received: cancel it",
            })
            expect((await getReturn(id)).status).toEqual("requested")

            await attempt(`fulfillments/${fulfillmentId}/cancel`)
            expect((await attempt(`returns/${id}/cancel`)).status).toEqual(200)
          }
        )

        it("is refused while another of its shipments is to be sent, and goes through once that one is canceled", async () => {
          const id = await requestLost()
          // Another return's, for want of a route that makes a second one.
          const { id: other, fulfillmentId } = await requestShipped(1)
          const links = getContainer().resolve(ContainerRegistrationKeys.LINK)
          const linkTo = (return_id: string) => ({
            [Modules.ORDER]: { return_id },
            [Modules.FULFILLMENT]: { fulfillment_id: fulfillmentId },
          })
          await links.dismiss(linkTo(other))
          await links.create(linkTo(id))
          expect((await readReturn(id)).fulfillments).toHaveLength(2)

          const { status, data } = await close(id)

          expect(status).toEqual(400)
          expect(data).toMatchObject({
            type: "not_allowed",
            message:
              "Can't close a return with a shipment still to be sent: cancel that shipment",
          })
          expect((await getReturn(id)).status).toEqual("requested")

          await attempt(`fulfillments/${fulfillmentId}/cancel`)
          expect((await close(id)).status).toEqual(200)
          expect((await getReturn(id)).status).toEqual("canceled")
        })
      })

      it("answers 404 for a return that doesn't exist", async () => {
        const { status, data } = await close("return_none")

        expect(status).toEqual(404)
        expect(data.message).toEqual("Return id not found: return_none")
      })
    })
  },
})
