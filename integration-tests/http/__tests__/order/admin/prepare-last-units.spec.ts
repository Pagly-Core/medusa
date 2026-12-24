import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import { setTimeout as wait } from "timers/promises"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"
import { createOrderSeeder } from "../../fixtures/order"

jest.setTimeout(300000)

/**
 * Pagly: a line is prepared in parts, and that undone, also when all the stock
 * of its location is reserved.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    /** What each line takes of each inventory item, by the variant's title. */
    const PIECES = {
      plain: { plain: 1 },
      double: { double: 2 },
      kit: { one: 1, three: 3 },
      backordered: { backordered: 1 },
    }
    type Kind = keyof typeof PIECES
    const KINDS = Object.keys(PIECES) as Kind[]

    const inventoryItems: Record<string, string> = {}
    const lines = {} as Record<Kind, any>
    let order
    let location
    let salesChannel
    let region
    let shippingOption

    const post = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data
    const get = async (path: string) =>
      (await api.get(`/admin/${path}`, adminHeaders)).data
    const attempt = async (path: string, body = {}) => {
      const { status, data } = await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)

      return { status, message: data.message, data }
    }
    const DONE = { status: 200, message: undefined }

    const stockedOf = (kind: Kind, units: number) =>
      kind === "backordered" ? units - 3 : units

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)

      location = (await post("stock-locations", { name: "first" }))
        .stock_location
      // Three of each, all of them sold below; none of the backordered one.
      for (const kind of KINDS) {
        for (const [sku, n] of Object.entries(PIECES[kind])) {
          const { inventory_item } = await post("inventory-items", { sku })
          inventoryItems[sku] = inventory_item.id
          await post(`inventory-items/${inventory_item.id}/location-levels`, {
            location_id: location.id,
            stocked_quantity: stockedOf(kind, 3) * n,
          })
        }
      }
      const { shipping_profile } = await post("shipping-profiles", {
        name: "ships",
        type: "default",
      })
      const { product } = await post("products", {
        title: "Shirt",
        status: "published",
        shipping_profile_id: shipping_profile.id,
        options: [{ title: "kind", values: KINDS }],
        variants: KINDS.map((kind) => ({
          title: kind,
          options: { kind },
          prices: [{ currency_code: "usd", amount: 10 }],
          manage_inventory: true,
          allow_backorder: kind === "backordered",
          inventory_items: Object.entries(PIECES[kind]).map(
            ([sku, required_quantity]) => ({
              inventory_item_id: inventoryItems[sku],
              required_quantity,
            })
          ),
        })),
      })
      ;({ order, salesChannel, region, shippingOption } =
        await createOrderSeeder({
          api,
          container,
          stockChannelOverride: location,
          shippingProfileOverride: shipping_profile,
          additionalProducts: product.variants.map(({ id }) => ({
            variant_id: id,
            quantity: 3,
          })),
        }))
      for (const kind of KINDS) {
        lines[kind] = order.items.find((i) => i.variant_title === kind)
      }

      await dbUtils.snapshot()
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    const prepare = async (
      { id }: { id: string },
      quantity: number,
      { from = location, of = order } = {}
    ) => {
      const { data, ...answer } = await attempt(
        `orders/${of.id}/fulfillments`,
        {
          items: [{ id, quantity }],
          location_id: from.id,
          shipping_option_id: shippingOption.id,
        }
      )

      return answer
    }
    const cancelPrepared = async () => {
      const { fulfillments } = (
        await get(`orders/${order.id}?fields=*fulfillments`)
      ).order
      const { id } = fulfillments.find((f) => !f.canceled_at)
      const { data, ...answer } = await attempt(
        `orders/${order.id}/fulfillments/${id}/cancel`
      )

      return answer
    }

    const readReservations = async ({ id }: { id: string }) =>
      (
        await get(`reservations?line_item_id[]=${id}&fields=%2Ballow_backorder`)
      ).reservations
        .map(({ updated_at, ...reservation }) => reservation)
        .sort((a, b) => a.id.localeCompare(b.id))
    const readLevels = async (sku: string) =>
      (
        await get(`inventory-items/${inventoryItems[sku]}/location-levels`)
      ).inventory_levels.map(({ updated_at, ...level }) => level)
    const readAll = async (kind: Kind) => ({
      reservations: await readReservations(lines[kind]),
      levels: await Promise.all(Object.keys(PIECES[kind]).map(readLevels)),
      prepared: await readPrepared(lines[kind]),
    })
    const readPrepared = async ({ id }: { id: string }) =>
      (await get(`orders/${order.id}`)).order.items.find((i) => i.id === id)
        .detail.fulfilled_quantity
    const readActive = async () =>
      (
        await get(`orders/${order.id}?fields=*fulfillments`)
      ).order.fulfillments.filter((f) => !f.canceled_at).length

    /** Stocked and reserved, by location: the first one goes first. */
    const levelsOf = async (sku: string) =>
      (await readLevels(sku))
        .sort((a, b) =>
          a.location_id === location.id
            ? -1
            : b.location_id === location.id
            ? 1
            : 0
        )
        .map((l) => [l.stocked_quantity, l.reserved_quantity])
    const expectUnits = async (
      kind: Kind,
      { stocked, reserved }: { stocked: number; reserved: number }
    ) => {
      for (const [sku, n] of Object.entries(PIECES[kind])) {
        expect(await levelsOf(sku)).toEqual([[stocked * n, reserved * n]])
      }
      const reservations = await readReservations(lines[kind])
      expect(
        Object.fromEntries(
          reservations.map((r) => [r.inventory_item_id, r.quantity])
        )
      ).toEqual(
        reserved
          ? Object.fromEntries(
              Object.entries(PIECES[kind]).map(([sku, n]) => [
                inventoryItems[sku],
                n * reserved,
              ])
            )
          : {}
      )
    }
    const setStock = async (
      sku: string,
      stocked_quantity: number,
      at = location
    ) =>
      await post(
        `inventory-items/${inventoryItems[sku]}/location-levels/${at.id}`,
        { stocked_quantity }
      )

    /** Who stops what is being done, and with which call. */
    const refuse = (
      by: typeof Modules.ORDER | typeof Modules.INVENTORY,
      method: string
    ) =>
      jest
        .spyOn(getContainer().resolve(by) as any, method)
        .mockRejectedValueOnce(new Error(`${method} refused`))

    describe.each(KINDS)("%s, the last three of them", (kind) => {
      it("one prepared, then the rest", async () => {
        expect(await prepare(lines[kind], 1)).toEqual(DONE)
        await expectUnits(kind, { stocked: stockedOf(kind, 2), reserved: 2 })

        expect(await prepare(lines[kind], 2)).toEqual(DONE)
        await expectUnits(kind, { stocked: stockedOf(kind, 0), reserved: 0 })
      })

      it("one prepared, the order edited down to two, then the rest", async () => {
        const { id } = lines[kind]
        expect(await prepare(lines[kind], 1)).toEqual(DONE)

        await post("order-edits", { order_id: order.id })
        await post(`order-edits/${order.id}/items/item/${id}`, { quantity: 2 })
        await post(`order-edits/${order.id}/request`)
        await post(`order-edits/${order.id}/confirm`)
        await expectUnits(kind, { stocked: stockedOf(kind, 2), reserved: 1 })

        expect(await prepare(lines[kind], 1)).toEqual(DONE)
        await expectUnits(kind, { stocked: stockedOf(kind, 1), reserved: 0 })
        expect(await readPrepared(lines[kind])).toEqual(2)
      })

      it("one prepared and cancelled: all as it was", async () => {
        const before = await readAll(kind)
        expect(await prepare(lines[kind], 1)).toEqual(DONE)

        expect(await cancelPrepared()).toEqual(DONE)

        expect(await readAll(kind)).toEqual(before)
        expect(await prepare(lines[kind], 3)).toEqual(DONE)
      })

      describe.each([[1], [3]])("%s prepared", (quantity) => {
        it.each([
          [Modules.ORDER, "registerFulfillment"],
          [Modules.INVENTORY, "adjustInventory"],
        ])("and the %s refuses it (%s): all as it was", async (by, method) => {
          const before = await readAll(kind)
          refuse(by, method)

          expect((await prepare(lines[kind], quantity)).status).toEqual(500)

          expect(await readAll(kind)).toEqual(before)
          expect(await readActive()).toEqual(0)
        })

        it.each([
          [Modules.ORDER, "cancelFulfillment"],
          [Modules.INVENTORY, "adjustInventory"],
          [Modules.INVENTORY, "updateReservationItems"],
        ])(
          "and the %s refuses to cancel it (%s): all as it was",
          async (by, method) => {
            expect(await prepare(lines[kind], quantity)).toEqual(DONE)
            const before = await readAll(kind)
            refuse(by, method)

            expect((await cancelPrepared()).status).toEqual(500)

            expect(await readAll(kind)).toEqual(before)
            expect(await readActive()).toEqual(1)
          }
        )
      })
    })

    /** Two more of "plain", sold in another order. */
    const sellTwoMore = async () => {
      const { draft_order } = await post("draft-orders", {
        email: "other@example.com",
        region_id: region.id,
        sales_channel_id: salesChannel.id,
        items: [{ variant_id: lines.plain.variant_id, quantity: 2 }],
      })
      const { order: other } = await post(
        `draft-orders/${draft_order.id}/convert-to-order`
      )
      const [line] = (await get(`orders/${other.id}`)).order.items

      return { other, line }
    }

    it("two orders sharing the last units", async () => {
      await setStock("plain", 5)
      const { other, line } = await sellTwoMore()
      expect(await levelsOf("plain")).toEqual([[5, 5]])

      expect(await prepare(lines.plain, 1)).toEqual(DONE)
      expect(await levelsOf("plain")).toEqual([[4, 4]])
      expect(await prepare(line, 1, { of: other })).toEqual(DONE)
      expect(await levelsOf("plain")).toEqual([[3, 3]])

      expect(await prepare(lines.plain, 2)).toEqual(DONE)
      expect(await prepare(line, 1, { of: other })).toEqual(DONE)
      expect(await levelsOf("plain")).toEqual([[0, 0]])
    })

    describe("the stock was corrected below what is reserved", () => {
      it.each([[2], [1], [0]])(
        "to %s, one is prepared and cancelled",
        async (stock) => {
          await setStock("plain", stock)
          const before = await readAll("plain")

          expect(await prepare(lines.plain, 1)).toEqual(DONE)
          await expectUnits("plain", { stocked: stock - 1, reserved: 2 })

          expect(await cancelPrepared()).toEqual(DONE)
          expect(await readAll("plain")).toEqual(before)
        }
      )

      it.each([[1], [3]])(
        "after %s were prepared, and that is cancelled",
        async (quantity) => {
          await setStock("plain", 4)
          expect(await prepare(lines.plain, quantity)).toEqual(DONE)
          await setStock("plain", 0)

          expect(await cancelPrepared()).toEqual(DONE)

          await expectUnits("plain", { stocked: quantity, reserved: 3 })
        }
      )

      it("after three were prepared, with others sold in another order", async () => {
        await setStock("plain", 5)
        await sellTwoMore()
        expect(await prepare(lines.plain, 3)).toEqual(DONE)
        await setStock("plain", 0)

        expect(await cancelPrepared()).toEqual(DONE)

        expect(await levelsOf("plain")).toEqual([[3, 5]])
        expect(await readReservations(lines.plain)).toEqual([
          expect.objectContaining({ quantity: 3, allow_backorder: false }),
        ])
      })

      it("one prepared, and the order refuses it: all as it was", async () => {
        await setStock("plain", 1)
        const before = await readAll("plain")
        refuse(Modules.ORDER, "registerFulfillment")

        expect((await prepare(lines.plain, 1)).status).toEqual(500)

        expect(await readAll("plain")).toEqual(before)
      })
    })

    describe("prepared from a second location", () => {
      let second

      const stockSecond = async (stocked_quantity: number) => {
        second = (await post("stock-locations", { name: "second" }))
          .stock_location
        await post(`inventory-items/${inventoryItems.plain}/location-levels`, {
          location_id: second.id,
          stocked_quantity,
        })
      }

      it("with enough there: what is left waits there", async () => {
        await stockSecond(3)

        expect(await prepare(lines.plain, 1, { from: second })).toEqual(DONE)
        expect(await levelsOf("plain")).toEqual([
          [3, 0],
          [2, 2],
        ])

        expect(await prepare(lines.plain, 1, { from: second })).toEqual(DONE)
        expect(await prepare(lines.plain, 1, { from: second })).toEqual(DONE)
        expect(await levelsOf("plain")).toEqual([
          [3, 0],
          [0, 0],
        ])
      })

      it("and the order refuses it: all as it was", async () => {
        await stockSecond(3)
        const before = await readAll("plain")
        refuse(Modules.ORDER, "registerFulfillment")

        expect(
          (await prepare(lines.plain, 1, { from: second })).status
        ).toEqual(500)

        expect(await readAll("plain")).toEqual(before)
      })

      it("with none there it is still refused", async () => {
        await stockSecond(0)
        const before = await readAll("plain")

        expect(await prepare(lines.plain, 1, { from: second })).toEqual({
          status: 400,
          message: expect.stringContaining("Not enough stock"),
        })

        expect(await readAll("plain")).toEqual(before)
      })
    })

    describe("nobody takes one of the last units while", () => {
      /** Somebody asks for one after each write to the inventory. */
      const askAfterEachWrite = () => {
        const inventory = getContainer().resolve(Modules.INVENTORY) as any
        const others: Promise<{ status: number }>[] = []
        for (const method of [
          "adjustInventory",
          "createReservationItems",
          "updateReservationItems",
          "softDeleteReservationItems",
          "deleteReservationItems",
          "restoreReservationItems",
        ]) {
          const original = inventory[method].bind(inventory)
          jest.spyOn(inventory, method).mockImplementation(async (...args) => {
            const [data] = args as any[]
            const result = await original(...args)
            if (![data].flat().some((d) => d.description === "somebody else")) {
              others.push(
                attempt("reservations", {
                  inventory_item_id: inventoryItems.plain,
                  location_id: location.id,
                  quantity: 1,
                  description: "somebody else",
                })
              )
              // Long enough for the next step to be held up by it.
              await wait(100)
            }

            return result
          })
        }

        return async () => {
          const statuses = (await Promise.all(others)).map((o) => o.status)
          expect(statuses.length).toBeGreaterThan(1)
          expect(new Set(statuses)).toEqual(new Set([400]))
        }
      }

      it.each([[1], [3]])("%s are prepared", async (quantity) => {
        const expectNoneTaken = askAfterEachWrite()

        expect(await prepare(lines.plain, quantity)).toEqual(DONE)

        await expectNoneTaken()
        await expectUnits("plain", {
          stocked: 3 - quantity,
          reserved: 3 - quantity,
        })
      })

      it.each([[1], [3]])(
        "%s are prepared, and the order refuses it",
        async (quantity) => {
          const expectNoneTaken = askAfterEachWrite()
          // Once the reservations are written, or there is nothing to undo.
          jest
            .spyOn(
              getContainer().resolve(Modules.ORDER) as any,
              "registerFulfillment"
            )
            .mockImplementationOnce(async () => {
              await wait(1000)
              throw new Error("registerFulfillment refused")
            })

          expect((await prepare(lines.plain, quantity)).status).toEqual(500)

          await expectNoneTaken()
          await expectUnits("plain", { stocked: 3, reserved: 3 })
        }
      )

      it.each([[1], [3]])("%s are cancelled", async (quantity) => {
        expect(await prepare(lines.plain, quantity)).toEqual(DONE)
        const expectNoneTaken = askAfterEachWrite()

        expect(await cancelPrepared()).toEqual(DONE)

        await expectNoneTaken()
        await expectUnits("plain", { stocked: 3, reserved: 3 })
      })
    })

    describe("two people at once, with stock to spare", () => {
      beforeEach(async () => {
        await setStock("plain", 10)
      })

      it("prepare one each", async () => {
        expect(
          await Promise.all([prepare(lines.plain, 1), prepare(lines.plain, 1)])
        ).toEqual([DONE, DONE])

        await expectUnits("plain", { stocked: 8, reserved: 1 })
        expect(await readPrepared(lines.plain)).toEqual(2)
        expect(await readActive()).toEqual(2)
      })

      it.each([[2], [3]])(
        "prepare %s each: only one of them can",
        async (quantity) => {
          const answers = await Promise.all([
            prepare(lines.plain, quantity),
            prepare(lines.plain, quantity),
          ])

          expect(answers.map(({ status }) => status).sort()).toEqual([200, 400])
          await expectUnits("plain", {
            stocked: 10 - quantity,
            reserved: 3 - quantity,
          })
          expect(await readPrepared(lines.plain)).toEqual(quantity)
          expect(await readActive()).toEqual(1)
        }
      )

      it("one prepares and the other cancels", async () => {
        expect(await prepare(lines.plain, 1)).toEqual(DONE)

        expect(
          await Promise.all([cancelPrepared(), prepare(lines.plain, 1)])
        ).toEqual([DONE, DONE])

        await expectUnits("plain", { stocked: 9, reserved: 2 })
        expect(await readPrepared(lines.plain)).toEqual(1)
        expect(await readActive()).toEqual(1)
      })

      it("cancel the same one: only one of them can", async () => {
        expect(await prepare(lines.plain, 1)).toEqual(DONE)

        const answers = await Promise.all([cancelPrepared(), cancelPrepared()])

        expect(answers.map(({ status }) => status).sort()).toEqual([200, 400])
        await expectUnits("plain", { stocked: 10, reserved: 3 })
        expect(await readPrepared(lines.plain)).toEqual(0)
      })

      it.each([
        [1, 200],
        [2, 400],
      ])(
        "prepare %s each, and the provider answers the first one last: it gets %s",
        async (quantity, status) => {
          const service = getContainer().resolve(Modules.FULFILLMENT) as any
          const original = service.createFulfillment.bind(service)
          let asked
          const isAsked = new Promise((resolve) => (asked = resolve))
          let answer
          const canAnswer = new Promise((resolve) => (answer = resolve))
          jest
            .spyOn(service, "createFulfillment")
            .mockImplementationOnce(async (...args) => {
              asked()
              await canAnswer

              return await original(...args)
            })

          const first = prepare(lines.plain, quantity)
          await isAsked
          // The order isn't held meanwhile.
          expect(await prepare(lines.plain, quantity)).toEqual(DONE)
          answer()

          expect((await first).status).toEqual(status)
          const prepared = status === 200 ? quantity * 2 : quantity
          await expectUnits("plain", {
            stocked: 10 - prepared,
            reserved: 3 - prepared,
          })
          expect(await readPrepared(lines.plain)).toEqual(prepared)
          expect(await readActive()).toEqual(prepared / quantity)
        }
      )
    })
  },
})
