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
    let product
    let untracked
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
      ;({ product } = await post("products", {
        title: "Shirt",
        status: "published",
        shipping_profile_id: shipping_profile.id,
        options: [{ title: "kind", values: [...KINDS, "untracked"] }],
        variants: [
          ...KINDS.map((kind) => ({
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
          {
            title: "untracked",
            options: { kind: "untracked" },
            prices: [{ currency_code: "usd", amount: 10 }],
            manage_inventory: false,
          },
        ],
      }))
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
      untracked = order.items.find((i) => i.variant_title === "untracked")

      await dbUtils.snapshot()
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    const prepare = async (
      line: { id: string } | { id: string }[],
      quantity: number,
      { from = location, of = order } = {}
    ) => {
      const { data, ...answer } = await attempt(
        `orders/${of.id}/fulfillments`,
        {
          items: [line].flat().map(({ id }) => ({ id, quantity })),
          location_id: from.id,
          shipping_option_id: shippingOption.id,
        }
      )

      return answer
    }
    const cancel = async ({ id }: { id: string }) => {
      const { data, ...answer } = await attempt(
        `orders/${order.id}/fulfillments/${id}/cancel`
      )

      return answer
    }
    const cancelPrepared = async ({ from = location } = {}) =>
      await cancel(
        (await listActive()).find(({ location_id }) => location_id === from.id)
      )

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
    const listActive = async () =>
      (
        await get(`orders/${order.id}?fields=*fulfillments,*fulfillments.items`)
      ).order.fulfillments.filter((f) => !f.canceled_at)
    const readActive = async () => (await listActive()).length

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

    /** The provider answers the next request only when told to. */
    const holdProvider = () => {
      const service = getContainer().resolve(Modules.FULFILLMENT) as any
      const original = service.createFulfillment.bind(service)
      let asked
      const isAsked = new Promise((resolve) => (asked = resolve))
      let answer
      const canAnswer = new Promise((resolve) => (answer = resolve))
      const provider = jest
        .spyOn(service, "createFulfillment")
        .mockImplementationOnce(async (...args) => {
          asked()
          await canAnswer

          return await original(...args)
        })

      return { provider, isAsked, answer }
    }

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

      const stockSecond = async (units: number, kind: Kind = "plain") => {
        second = (await post("stock-locations", { name: "second" }))
          .stock_location
        for (const [sku, n] of Object.entries(PIECES[kind])) {
          await post(`inventory-items/${inventoryItems[sku]}/location-levels`, {
            location_id: second.id,
            stocked_quantity: units * n,
          })
        }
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

      describe("after one from the first, and that one is cancelled", () => {
        const REFUSED = {
          status: 400,
          message: expect.stringContaining("reserved at another location"),
        }
        const prepareOneFromEach = async (kind: Kind) => {
          expect(await prepare(lines[kind], 1)).toEqual(DONE)
          expect(await prepare(lines[kind], 1, { from: second })).toEqual(DONE)
        }

        it.each([["plain"], ["double"], ["kit"]] as [Kind][])(
          "%s: refused when what is left has no room there",
          async (kind) => {
            await stockSecond(2, kind)
            await prepareOneFromEach(kind)
            const before = await readAll(kind)

            expect(await cancelPrepared()).toEqual(REFUSED)

            expect(await readAll(kind)).toEqual(before)
            expect(await readActive()).toEqual(2)
            for (const [sku, n] of Object.entries(PIECES[kind])) {
              expect(await levelsOf(sku)).toEqual([
                [2 * n, 0],
                [n, n],
              ])
            }
          }
        )

        it("refused with another line that has room: all as it was", async () => {
          await stockSecond(2)
          expect(await prepare([lines.double, lines.plain], 1)).toEqual(DONE)
          expect(await prepare(lines.plain, 1, { from: second })).toEqual(DONE)
          const before = [await readAll("double"), await readAll("plain")]

          expect(await cancelPrepared()).toEqual(REFUSED)

          expect([await readAll("double"), await readAll("plain")]).toEqual(
            before
          )
        })

        it("refused, it can be once what is left is moved to the first", async () => {
          await stockSecond(2)
          await prepareOneFromEach("plain")
          expect(await cancelPrepared()).toEqual(REFUSED)

          const [{ id }] = await readReservations(lines.plain)
          await post(`reservations/${id}`, { location_id: location.id })

          expect(await cancelPrepared()).toEqual(DONE)
          expect(await levelsOf("plain")).toEqual([
            [3, 2],
            [1, 0],
          ])
        })

        it("refused, a kit can be once all its pieces are moved to the first", async () => {
          const REFUSED_WITH_WHAT_TO_DO = {
            status: 400,
            message: expect.stringContaining(
              "move everything reserved for it to the fulfillment's location"
            ),
          }
          await stockSecond(2, "kit")
          await prepareOneFromEach("kit")

          for (const { id } of await readReservations(lines.kit)) {
            expect(await cancelPrepared()).toEqual(REFUSED_WITH_WHAT_TO_DO)
            await post(`reservations/${id}`, { location_id: location.id })
          }

          expect(await cancelPrepared()).toEqual(DONE)
          for (const [sku, n] of Object.entries(PIECES.kit)) {
            expect(await levelsOf(sku)).toEqual([
              [3 * n, 2 * n],
              [n, 0],
            ])
          }
        })

        it("refused, it can be once what is left is prepared", async () => {
          await stockSecond(2)
          await prepareOneFromEach("plain")
          expect(await cancelPrepared()).toEqual(REFUSED)

          expect(await prepare(lines.plain, 1, { from: second })).toEqual(DONE)

          expect(await cancelPrepared()).toEqual(DONE)
          expect(await levelsOf("plain")).toEqual([
            [3, 1],
            [0, 0],
          ])
        })

        it("refused, it can be once there is stock for it", async () => {
          await stockSecond(2)
          await prepareOneFromEach("plain")
          expect(await cancelPrepared()).toEqual(REFUSED)

          await setStock("plain", 2, second)

          expect(await cancelPrepared()).toEqual(DONE)
          expect(await levelsOf("plain")).toEqual([
            [3, 0],
            [2, 2],
          ])
        })

        it("the one from the second can always be", async () => {
          await stockSecond(2)
          await prepareOneFromEach("plain")
          await setStock("plain", 0, second)

          expect(await cancelPrepared({ from: second })).toEqual(DONE)

          expect(await levelsOf("plain")).toEqual([
            [2, 0],
            [1, 2],
          ])
        })

        it("with room there, it waits there with what is left", async () => {
          await stockSecond(3)
          await prepareOneFromEach("plain")

          expect(await cancelPrepared()).toEqual(DONE)

          expect(await levelsOf("plain")).toEqual([
            [3, 0],
            [2, 2],
          ])
        })

        it("one that sells without stock waits there too", async () => {
          await stockSecond(0, "backordered")
          await prepareOneFromEach("backordered")

          expect(await cancelPrepared()).toEqual(DONE)

          expect(await levelsOf("backordered")).toEqual([
            [0, 0],
            [-1, 2],
          ])
        })

        it.each([
          ["plain is raised and double refused", 1],
          ["both are raised, and the stock refused", 0],
        ])("%s: all as it was", async (_, raises) => {
          await stockSecond(3)
          expect(await prepare([lines.double, lines.plain], 1)).toEqual(DONE)
          expect(await prepare(lines.plain, 1, { from: second })).toEqual(DONE)
          const before = [await readAll("double"), await readAll("plain")]
          const inventory = getContainer().resolve(Modules.INVENTORY) as any
          if (raises) {
            const original = inventory.updateReservationItems.bind(inventory)
            jest
              .spyOn(inventory, "updateReservationItems")
              .mockImplementationOnce(original)
              .mockRejectedValueOnce(new Error("refused"))
          } else {
            refuse(Modules.INVENTORY, "adjustInventory")
          }

          expect((await cancelPrepared()).status).toEqual(500)

          expect([await readAll("double"), await readAll("plain")]).toEqual(
            before
          )
        })
      })
    })

    describe("what the shipment says is what leaves the stock", () => {
      it.each(KINDS)(
        "%s: prepared again while all of it is being cancelled",
        async (kind) => {
          expect(await prepare(lines[kind], 3)).toEqual(DONE)
          const { provider, isAsked, answer } = holdProvider()

          const again = prepare(lines[kind], 1)
          await Promise.race([isAsked, again])
          expect(await cancelPrepared()).toEqual(DONE)
          answer()

          expect(await again).toEqual({
            status: 400,
            message: expect.stringContaining("No stock reservation found"),
          })
          expect(provider).not.toHaveBeenCalled()
          await expectUnits(kind, { stocked: stockedOf(kind, 3), reserved: 3 })
          expect(await readPrepared(lines[kind])).toEqual(0)
          expect(await readActive()).toEqual(0)
        }
      )

      const CHANGED = {
        status: 400,
        message: expect.stringContaining("changed while"),
      }

      it("a piece of the kit stops being reserved meanwhile", async () => {
        const { isAsked, answer } = holdProvider()
        const first = prepare(lines.kit, 1)
        await isAsked
        const { id } = (await readReservations(lines.kit)).find(
          (r) => r.inventory_item_id === inventoryItems.three
        )
        await api.delete(`/admin/reservations/${id}`, adminHeaders)
        answer()

        expect(await first).toEqual(CHANGED)

        expect(await levelsOf("one")).toEqual([[3, 3]])
        expect(await levelsOf("three")).toEqual([[9, 0]])
        expect(await readActive()).toEqual(0)
      })

      it("an untracked one is reserved by hand meanwhile", async () => {
        await setStock("plain", 4)
        const { isAsked, answer } = holdProvider()
        const first = prepare(untracked, 1)
        await isAsked
        await post("reservations", {
          line_item_id: untracked.id,
          inventory_item_id: inventoryItems.plain,
          location_id: location.id,
          quantity: 1,
        })
        answer()

        expect(await first).toEqual(CHANGED)

        expect(await levelsOf("plain")).toEqual([[4, 4]])
        expect(await readActive()).toEqual(0)
      })
    })

    describe("the same line twice in one request", () => {
      const askTwice = async (line: { id: string }) => {
        const provider = jest.spyOn(
          getContainer().resolve(Modules.FULFILLMENT) as any,
          "createFulfillment"
        )
        const answer = await prepare([line, line], 1)

        return { answer, asked: provider.mock.calls.length }
      }
      const expectRefused = async (kind: Kind) => {
        const before = await readAll(kind)

        expect(await askTwice(lines[kind])).toEqual({
          asked: 0,
          answer: {
            status: 400,
            message: expect.stringContaining("is repeated"),
          },
        })

        expect(await readAll(kind)).toEqual(before)
        expect(await readActive()).toEqual(0)
      }

      it.each(KINDS)("%s: refused before the provider is asked", expectRefused)

      it("reserved, and not tracked since then: refused too", async () => {
        await post(
          `products/${product.id}/variants/${lines.plain.variant_id}`,
          { manage_inventory: false }
        )

        await expectRefused("plain")
      })

      it("not tracked: prepared", async () => {
        expect(await askTwice(untracked)).toEqual({ asked: 1, answer: DONE })
      })
    })

    describe("a variant that changed after the sale", () => {
      const change = async (line, data) =>
        await post(`products/${product.id}/variants/${line.variant_id}`, data)
      const remove = async (line) =>
        await api.delete(
          `/admin/products/${product.id}/variants/${line.variant_id}`,
          adminHeaders
        )

      it("never tracked: prepared and cancelled", async () => {
        expect(await prepare(untracked, 1)).toEqual(DONE)
        expect(await cancelPrepared()).toEqual(DONE)
        expect(await prepare(untracked, 3)).toEqual(DONE)
      })

      it("tracked since then: it has to be reserved first", async () => {
        await change(untracked, { manage_inventory: true })

        expect(await prepare(untracked, 1)).toEqual({
          status: 400,
          message: expect.stringContaining("No stock reservation found"),
        })
      })

      it("not tracked since then: its units leave all the same", async () => {
        await change(lines.plain, { manage_inventory: false })

        expect(await prepare(lines.plain, 1)).toEqual(DONE)
        await expectUnits("plain", { stocked: 2, reserved: 2 })
        expect(await prepare(lines.plain, 2)).toEqual(DONE)
        await expectUnits("plain", { stocked: 0, reserved: 0 })
      })

      it("sold without stock since then", async () => {
        await setStock("plain", 0)
        await change(lines.plain, { allow_backorder: true })

        expect(await prepare(lines.plain, 3)).toEqual(DONE)
        await expectUnits("plain", { stocked: -3, reserved: 0 })
      })

      it("deleted, when it wasn't tracked", async () => {
        await remove(untracked)

        expect(await prepare(untracked, 1)).toEqual(DONE)
        expect(await prepare(untracked, 2)).toEqual(DONE)
      })

      it("deleted, once its units aren't reserved", async () => {
        const [{ id }] = await readReservations(lines.plain)
        await api.delete(`/admin/reservations/${id}`, adminHeaders)
        await remove(lines.plain)

        expect(await prepare(lines.plain, 1)).toEqual(DONE)
        expect(await prepare(lines.plain, 2)).toEqual(DONE)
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
          const { isAsked, answer } = holdProvider()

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

    it("two people at once, ninety times, whatever each one does", async () => {
      const seed = Number(process.env.PREPARE_SEED ?? 197)
      let state = seed
      const upTo = (n: number) => {
        state = (state * 48271) % 2147483647
        return state % n
      }
      const second = (await post("stock-locations", { name: "second" }))
        .stock_location
      const kinds: Kind[] = ["plain", "kit"]
      for (const kind of kinds) {
        for (const [sku, n] of Object.entries(PIECES[kind])) {
          await post(`inventory-items/${inventoryItems[sku]}/location-levels`, {
            location_id: second.id,
            stocked_quantity: 3 * n,
          })
        }
      }
      const service = getContainer().resolve(Modules.FULFILLMENT) as any
      const original = service.createFulfillment.bind(service)
      jest
        .spyOn(service, "createFulfillment")
        .mockImplementation(async (...args) => {
          await wait(upTo(60))

          return await original(...args)
        })

      const done: string[] = []
      let left: any[] = []
      for (let round = 0; round < 90; round++) {
        const kind = kinds[upTo(2)]
        const active = left.filter((f) =>
          f.items.some((i) => i.line_item_id === lines[kind].id)
        )
        const act = async () => {
          const later = upTo(40)
          if (active.length && upTo(2)) {
            const fulfillment = active[upTo(active.length)]
            await wait(later)
            return ["cancel", (await cancel(fulfillment)).status]
          }
          const quantity = 1 + upTo(3)
          const from = [location, second][upTo(2)]
          await wait(later)
          return [
            `prepare ${quantity} from ${from.name}`,
            (await prepare(lines[kind], quantity, { from })).status,
          ]
        }
        const answers = await Promise.all([act(), act()])
        done.push(`${kind}: ${answers.map((a) => a.join(" ")).join(", ")}`)

        const levels: Record<string, number[][]> = {}
        const [now, reserved] = await Promise.all([
          get(
            `orders/${order.id}?fields=*items.detail,*fulfillments,*fulfillments.items`
          ),
          get(`reservations?limit=100`),
          ...kinds
            .flatMap((kind) => Object.keys(PIECES[kind]))
            .map(async (sku) => (levels[sku] = await levelsOf(sku))),
        ])
        left = now.order.fulfillments.filter((f) => !f.canceled_at)
        const expected: Record<string, unknown> = {}
        const found: Record<string, unknown> = {}
        for (const kind of kinds) {
          const items = left.flatMap((f) =>
            f.items
              .filter((i) => i.line_item_id === lines[kind].id)
              .map((i) => ({ ...i, location_id: f.location_id }))
          )
          const prepared = now.order.items.find((i) => i.id === lines[kind].id)
            .detail.fulfilled_quantity
          const reservations = reserved.reservations.filter(
            (r) => r.line_item_id === lines[kind].id
          )
          for (const [sku, n] of Object.entries(PIECES[kind])) {
            const inventory_item_id = inventoryItems[sku]
            const sum = (rows, location_id?: string) =>
              rows
                .filter(
                  (r) =>
                    r.inventory_item_id === inventory_item_id &&
                    (!location_id || r.location_id === location_id)
                )
                .reduce((total, r) => total + r.quantity, 0)
            // What left is what the shipments say, and the rest is reserved.
            expected[sku] = {
              shipped: prepared * n,
              reserved: (3 - prepared) * n,
              levels: [location, second].map(({ id }) => [
                3 * n - sum(items, id),
                sum(reservations, id),
              ]),
            }
            found[sku] = {
              shipped: sum(items),
              reserved: sum(reservations),
              levels: levels[sku],
            }
          }
        }
        expect({
          seed,
          done,
          ...found,
          refusals: answers
            .map(([, status]) => status)
            .filter((status) => status !== 200 && status !== 400),
        }).toEqual({ seed, done, ...expected, refusals: [] })
      }
      // Not only refusals.
      expect(done.filter((d) => /cancel 200/.test(d)).length).toBeGreaterThan(9)
      expect(done.filter((d) => /\w 200/.test(d)).length).toBeGreaterThan(29)
    })
  },
})
