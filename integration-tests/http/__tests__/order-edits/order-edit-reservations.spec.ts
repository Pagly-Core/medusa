import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { createOrderSeeder } from "../fixtures/order"

jest.setTimeout(300000)

/**
 * Pagly: an edited order keeps reserved only what is still to be prepared.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    /** What each line takes of each inventory item, by the variant's title. */
    const PIECES = {
      plain: { plain: 1 },
      double: { double: 2 },
      kit: { one: 1, three: 3 },
      backordered: { backordered: 1 },
      untracked: {},
    }
    type Kind = keyof typeof PIECES

    const inventoryItems: Record<string, string> = {}
    const lines = {} as Record<Kind, any>
    let order
    let location
    let salesChannel
    let variants: any[]

    const post = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data
    const attempt = async (path: string, body = {}) =>
      await api
        .post(`/admin/${path}`, body, adminHeaders)
        .catch((e) => e.response)
    const get = async (path: string) =>
      (await api.get(`/admin/${path}`, adminHeaders)).data

    beforeAll(async () => {
      const container = getContainer()
      await createAdminUser(dbConnection, adminHeaders, container)

      location = (await post("stock-locations", { name: "first" }))
        .stock_location
      for (const sku of ["plain", "double", "one", "three", "backordered"]) {
        const { inventory_item } = await post("inventory-items", { sku })
        inventoryItems[sku] = inventory_item.id
        await post(`inventory-items/${inventory_item.id}/location-levels`, {
          location_id: location.id,
          stocked_quantity: sku === "backordered" ? 0 : 100,
        })
      }
      const { shipping_profile } = await post("shipping-profiles", {
        name: "ships",
        type: "default",
      })
      const kinds = Object.keys(PIECES) as Kind[]
      const { product } = await post("products", {
        title: "Shirt",
        status: "published",
        shipping_profile_id: shipping_profile.id,
        options: [{ title: "kind", values: kinds }],
        variants: kinds.map((kind) => ({
          title: kind,
          options: { kind },
          prices: [{ currency_code: "usd", amount: 10 }],
          manage_inventory: kind !== "untracked",
          allow_backorder: kind === "backordered",
          inventory_items: Object.entries(PIECES[kind]).map(
            ([sku, required_quantity]) => ({
              inventory_item_id: inventoryItems[sku],
              required_quantity,
            })
          ),
        })),
      })
      variants = product.variants
      ;({ order, salesChannel } = await createOrderSeeder({
        api,
        container,
        stockChannelOverride: location,
        shippingProfileOverride: shipping_profile,
        additionalProducts: variants.map(({ id }) => ({
          variant_id: id,
          quantity: 3,
        })),
      }))
      for (const kind of kinds) {
        lines[kind] = order.items.find((i) => i.variant_title === kind)
      }

      await dbUtils.snapshot()
    })

    const prepare = async (id: string, quantity: number, from = location) => {
      const { status, data } = await attempt(
        `orders/${order.id}/fulfillments?fields=*fulfillments,*fulfillments.items`,
        { items: [{ id, quantity }], location_id: from.id }
      )
      expect([status, data.message]).toEqual([200, undefined])

      return data.order.fulfillments.find((f) => !f.shipped_at)
    }
    const send = async (id: string, quantity: number) => {
      const { id: fulfillmentId } = await prepare(id, quantity)
      await post(`orders/${order.id}/fulfillments/${fulfillmentId}/shipments`, {
        items: [{ id, quantity }],
      })
    }

    const beginEdit = async () =>
      await post("order-edits", { order_id: order.id })
    const set = async (id: string, body: Record<string, unknown>) =>
      await post(`order-edits/${order.id}/items/item/${id}`, body)
    const add = async (body: Record<string, unknown>) =>
      await post(`order-edits/${order.id}/items`, { items: [body] })
    const confirm = async () => {
      await post(`order-edits/${order.id}/request`)
      const { status, data } = await attempt(`order-edits/${order.id}/confirm`)

      return [status, data.message]
    }
    const edit = async (id: string, body: Record<string, unknown>) => {
      await beginEdit()
      await set(id, body)

      return await confirm()
    }
    const DONE = [200, undefined]

    const readReservations = async (id: string) =>
      (await get(`reservations?line_item_id[]=${id}`)).reservations
    /** The units reserved for a line, by the sku of what is reserved. */
    const getReserved = async (id: string) => {
      const reservations = await readReservations(id)
      const reserved = Object.fromEntries(
        reservations.map((r) => [
          Object.keys(inventoryItems).find(
            (sku) => inventoryItems[sku] === r.inventory_item_id
          ),
          r.quantity,
        ])
      )
      // One reservation of each: a second one would be hidden here.
      expect(Object.keys(reserved)).toHaveLength(reservations.length)

      return reserved
    }
    const getLevels = async (sku: string) =>
      (
        await get(`inventory-items/${inventoryItems[sku]}/location-levels`)
      ).inventory_levels.map((l) => ({
        location_id: l.location_id,
        stocked: l.stocked_quantity,
        reserved: l.reserved_quantity,
      }))
    const setStock = async (
      sku: string,
      stocked_quantity: number,
      at = location
    ) =>
      await post(
        `inventory-items/${inventoryItems[sku]}/location-levels/${at.id}`,
        { stocked_quantity }
      )

    describe.each(Object.keys(PIECES) as Kind[])(
      "%s, three of them",
      (kind) => {
        const unitsOf = (units: number) =>
          units
            ? Object.fromEntries(
                Object.entries(PIECES[kind]).map(([sku, n]) => [sku, n * units])
              )
            : {}

        it.each([
          // prepared, sent, then edited to, and still to prepare
          [0, 0, 5, 5],
          [0, 0, 2, 2],
          [1, 0, 5, 4],
          [1, 0, 2, 1],
          [1, 0, 1, 0],
          [0, 1, 4, 3],
          [0, 1, 2, 1],
          [1, 1, 4, 2],
          [1, 1, 2, 0],
          [3, 0, 4, 1],
          [0, 3, 4, 1],
        ])(
          "%s prepared and %s sent, edited to %s: %s stay reserved",
          async (prepared, sent, quantity, left) => {
            const { id } = lines[kind]
            if (sent) {
              await send(id, sent)
            }
            if (prepared) {
              await prepare(id, prepared)
            }
            expect(await getReserved(id)).toEqual(unitsOf(3 - prepared - sent))

            expect(await edit(id, { quantity })).toEqual(DONE)

            expect(await getReserved(id)).toEqual(unitsOf(left))
            for (const [sku, n] of Object.entries(PIECES[kind])) {
              expect(await getLevels(sku)).toEqual([
                expect.objectContaining({ reserved: n * left }),
              ])
            }

            // And what is left can be prepared, whole.
            if (left) {
              await prepare(id, left)
            }
            expect(await getReserved(id)).toEqual({})
          }
        )

        it("only its price changes, with all of them sent and no stock left", async () => {
          const { id } = lines[kind]
          await send(id, 3)
          // The backordered ones are below zero already.
          for (const sku of kind === "backordered"
            ? []
            : Object.keys(PIECES[kind])) {
            await setStock(sku, 0)
          }

          expect(await edit(id, { quantity: 3, unit_price: 20 })).toEqual(DONE)

          expect(await getReserved(id)).toEqual({})
        })
      }
    )

    it("only its price changes, with one prepared and less stock than was reserved", async () => {
      const { id } = lines.kit
      await prepare(id, 1)
      await setStock("three", 1)
      const before = await readReservations(id)
      expect(before).toHaveLength(2)

      expect(await edit(id, { quantity: 3, unit_price: 20 })).toEqual(DONE)

      const after = await readReservations(id)
      expect(after).toHaveLength(2)
      expect(after).toEqual(expect.arrayContaining(before))
    })

    it("only its price changes, with one of its reservations lowered by hand: whole again", async () => {
      const { id } = lines.kit
      const { id: three } = (await readReservations(id)).find(
        (r) => r.inventory_item_id === inventoryItems.three
      )
      await post(`reservations/${three}`, { quantity: 6 })
      expect(await getReserved(id)).toEqual({ one: 3, three: 6 })

      expect(await edit(id, { quantity: 3, unit_price: 20 })).toEqual(DONE)

      expect(await getReserved(id)).toEqual({ one: 3, three: 9 })
    })

    it("only its price changes, with a piece taken out of the kit: its units are free", async () => {
      const { id, product_id, variant_id } = lines.kit
      await api.delete(
        `/admin/products/${product_id}/variants/${variant_id}/inventory-items/${inventoryItems.three}`,
        adminHeaders
      )
      expect(await getReserved(id)).toEqual({ one: 3, three: 9 })

      expect(await edit(id, { quantity: 3, unit_price: 20 })).toEqual(DONE)

      expect(await getReserved(id)).toEqual({ one: 3 })
      expect(await getLevels("three")).toEqual([
        expect.objectContaining({ reserved: 0 }),
      ])
    })

    it("a line taken out frees all it had", async () => {
      await beginEdit()
      await set(lines.kit.id, { quantity: 0 })

      expect(await confirm()).toEqual(DONE)

      expect(await getReserved(lines.kit.id)).toEqual({})
      for (const sku of ["one", "three"]) {
        expect(await getLevels(sku)).toEqual([
          expect.objectContaining({ reserved: 0 }),
        ])
      }
    })

    it("a line added leaves the others' reservations as they were", async () => {
      await prepare(lines.plain.id, 1)
      const before = await readReservations(lines.plain.id)
      await beginEdit()
      await add({ variant_id: lines.double.variant_id, quantity: 2 })

      expect(await confirm()).toEqual(DONE)

      const { items } = (await get(`orders/${order.id}`)).order
      const added = items.find(
        (i) => !order.items.some(({ id }) => id === i.id)
      )
      expect(await getReserved(added.id)).toEqual({ double: 4 })
      expect(await readReservations(lines.plain.id)).toEqual(before)
    })

    it("a line that is added and one that is lowered to what left, in one edit", async () => {
      await send(lines.plain.id, 1)
      await prepare(lines.plain.id, 1)
      // Two free: the third is what is still reserved for the first line.
      await setStock("plain", 3)
      await beginEdit()
      await set(lines.plain.id, { quantity: 2 })
      await add({ variant_id: lines.plain.variant_id, quantity: 2 })

      expect(await confirm()).toEqual(DONE)

      const { items } = (await get(`orders/${order.id}`)).order
      const added = items.find(
        (i) => !order.items.some(({ id }) => id === i.id)
      )
      expect(await getReserved(lines.plain.id)).toEqual({})
      expect(await getReserved(added.id)).toEqual({ plain: 2 })
    })

    it("a line that is raised and one that is added of the same stock, only when they fit together", async () => {
      const { id, variant_id } = lines.plain
      const getAdded = async () =>
        (await get(`orders/${order.id}`)).order.items.find(
          (i) => !order.items.some(({ id }) => id === i.id)
        )
      const before = await readReservations(id)
      // Three are the line's own already: enough for each, one short for both.
      await setStock("plain", 5)
      await beginEdit()
      await set(id, { quantity: 4 })
      await add({ variant_id, quantity: 2 })

      const [status, message] = await confirm()
      expect(status).toEqual(400)
      expect(message).toContain("Not enough stock")
      expect(await getReserved(id)).toEqual({ plain: 3 })
      expect(await readReservations(id)).toHaveLength(before.length)
      expect(await getAdded()).toBeUndefined()

      await setStock("plain", 6)
      const again = await attempt(`order-edits/${order.id}/confirm`)
      expect([again.status, again.data.message]).toEqual(DONE)
      expect(await getReserved(id)).toEqual({ plain: 4 })
      expect(await getReserved((await getAdded()).id)).toEqual({ plain: 2 })
    })

    describe("with less stock than was reserved, corrected by hand", () => {
      const REFUSED = [400, expect.stringContaining("Not enough stock")]

      it.each([
        // of three, prepared, then edited to, and still to prepare
        ["plain", 0, 2, 2],
        ["plain", 0, 1, 1],
        ["plain", 1, 2, 1],
        ["plain", 1, 1, 0],
        ["double", 0, 2, 2],
        ["kit", 0, 2, 2],
        ["kit", 1, 2, 1],
      ] as const)(
        "%s, %s prepared, lowered to %s: %s stay reserved",
        async (kind, prepared, quantity, left) => {
          const { id } = lines[kind]
          if (prepared) {
            await prepare(id, prepared)
          }
          for (const sku of Object.keys(PIECES[kind])) {
            await setStock(sku, 0)
          }

          expect(await edit(id, { quantity })).toEqual(DONE)

          const units = Object.fromEntries(
            Object.entries(PIECES[kind]).map(([sku, n]) => [sku, n * left])
          )
          expect(await getReserved(id)).toEqual(left ? units : {})
          for (const [sku, reserved] of Object.entries(units)) {
            expect(await getLevels(sku)).toEqual([
              expect.objectContaining({ stocked: 0, reserved }),
            ])
          }
        }
      )

      it("raised is still refused", async () => {
        await setStock("plain", 1)

        expect(await edit(lines.plain.id, { quantity: 4 })).toEqual(REFUSED)

        expect(await getReserved(lines.plain.id)).toEqual({ plain: 3 })
      })

      it("lowered and then raised again is still refused", async () => {
        const { id } = lines.plain
        await setStock("plain", 1)
        expect(await edit(id, { quantity: 2 })).toEqual(DONE)

        expect(await edit(id, { quantity: 3 })).toEqual(REFUSED)

        expect(await getReserved(id)).toEqual({ plain: 2 })
      })

      it("lowered, it still counts against a line added of the same stock", async () => {
        const { id, variant_id } = lines.plain
        await beginEdit()
        await set(id, { quantity: 2 })
        await add({ variant_id, quantity: 4 })

        // Two are the line's own, so three are free.
        await setStock("plain", 5)
        expect(await confirm()).toEqual(REFUSED)
        expect(await getReserved(id)).toEqual({ plain: 3 })

        await setStock("plain", 6)
        const { status } = await attempt(`order-edits/${order.id}/confirm`)
        expect(status).toEqual(200)
        expect(await getReserved(id)).toEqual({ plain: 2 })
      })
    })

    describe("added with allow_backorder, with no stock for them", () => {
      let id: string

      beforeEach(async () => {
        await setStock("double", 6)
        await beginEdit()
        await add({
          variant_id: lines.double.variant_id,
          quantity: 5,
          allow_backorder: true,
        })
        expect(await confirm()).toEqual(DONE)
        const { items } = (await get(`orders/${order.id}`)).order
        id = items.find((i) => !order.items.some(({ id }) => id === i.id)).id
        expect(await getReserved(id)).toEqual({ double: 10 })
      })

      it("lowered", async () => {
        expect(await edit(id, { quantity: 4 })).toEqual(DONE)

        expect(await getReserved(id)).toEqual({ double: 8 })
      })

      it("lowered with one prepared", async () => {
        await prepare(id, 1)

        expect(await edit(id, { quantity: 4 })).toEqual(DONE)

        expect(await getReserved(id)).toEqual({ double: 6 })
      })

      it("only its price changes", async () => {
        expect(await edit(id, { quantity: 5, unit_price: 20 })).toEqual(DONE)

        expect(await getReserved(id)).toEqual({ double: 10 })
      })

      it("raised, with no stock for one more, is still refused", async () => {
        const [status, message] = await edit(id, { quantity: 6 })

        expect(status).toEqual(400)
        expect(message).toContain("Not enough stock")
        expect(await getReserved(id)).toEqual({ double: 10 })
      })
    })

    describe("with a second location", () => {
      let second
      const getPlaces = async (id: string) =>
        (await readReservations(id)).map((r) => [
          r.location_id === second.id ? "second" : "first",
          r.quantity,
        ])

      beforeEach(async () => {
        second = (await post("stock-locations", { name: "second" }))
          .stock_location
        await post(`stock-locations/${second.id}/sales-channels`, {
          add: [salesChannel.id],
        })
      })

      /** Three more of "plain", that only the second one could hold. */
      const addFromSecond = async () => {
        await post(`inventory-items/${inventoryItems.plain}/location-levels`, {
          location_id: second.id,
          stocked_quantity: 4,
        })
        // One free: three are the order's own line's.
        await setStock("plain", 4)
        await beginEdit()
        await add({ variant_id: lines.plain.variant_id, quantity: 3 })
        expect(await confirm()).toEqual(DONE)
        const { items } = (await get(`orders/${order.id}`)).order
        const { id } = items.find(
          (i) => !order.items.some(({ id }) => id === i.id)
        )
        expect(await getPlaces(id)).toEqual([["second", 3]])

        return id
      }

      it("lowered, they stay where they were", async () => {
        const id = await addFromSecond()

        expect(await edit(id, { quantity: 2 })).toEqual(DONE)

        expect(await getPlaces(id)).toEqual([["second", 2]])
      })

      it("lowered with one prepared, what is left stays where it was", async () => {
        const id = await addFromSecond()
        await prepare(id, 1, second)

        expect(await edit(id, { quantity: 2 })).toEqual(DONE)

        expect(await getPlaces(id)).toEqual([["second", 1]])
      })

      it("lowered with less stock there than was reserved, they stay where they were", async () => {
        const id = await addFromSecond()
        await setStock("plain", 0, second)

        expect(await edit(id, { quantity: 2 })).toEqual(DONE)

        expect(await getPlaces(id)).toEqual([["second", 2]])
      })

      it("raised with one prepared, with room there for one more", async () => {
        const id = await addFromSecond()
        await prepare(id, 1, second)
        await setStock("plain", 3, second)

        expect(await edit(id, { quantity: 4 })).toEqual(DONE)

        expect(await getPlaces(id)).toEqual([["second", 3]])
      })

      it("raised, its own units make room for it there, with room elsewhere too", async () => {
        const id = await addFromSecond()
        await setStock("plain", 100)

        expect(await edit(id, { quantity: 4 })).toEqual(DONE)

        expect(await getPlaces(id)).toEqual([["second", 4]])
      })

      it("raised past what is there, its own units make no room elsewhere", async () => {
        const id = await addFromSecond()
        // One short: four free, besides the three of the order's own line.
        await setStock("plain", 7)
        const { stock_location: third } = await post("stock-locations", {
          name: "third",
        })
        await post(`stock-locations/${third.id}/sales-channels`, {
          add: [salesChannel.id],
        })
        await post(`inventory-items/${inventoryItems.plain}/location-levels`, {
          location_id: third.id,
          stocked_quantity: 5,
        })

        expect(await edit(id, { quantity: 5 })).toEqual(DONE)

        expect(
          (await readReservations(id)).map((r) => [r.location_id, r.quantity])
        ).toEqual([[third.id, 5]])
      })

      it("lowered to what was prepared, nothing stays reserved", async () => {
        const id = await addFromSecond()
        await prepare(id, 1, second)

        expect(await edit(id, { quantity: 1 })).toEqual(DONE)

        expect(await getPlaces(id)).toEqual([])
      })
    })

    it.each([
      ["raised", 5],
      ["lowered", 2],
      ["with nothing left to prepare", 1],
    ])(
      "%s, a later failure puts the reservations back",
      async (_, quantity) => {
        const { id } = lines.kit
        await prepare(id, 1)
        const read = async () => ({
          reservations: (await readReservations(id)).map((r) => ({
            id: r.id,
            quantity: r.quantity,
            location_id: r.location_id,
            inventory_item_id: r.inventory_item_id,
          })),
          one: await getLevels("one"),
          three: await getLevels("three"),
          quantity: (await get(`orders/${order.id}`)).order.items.find(
            (i) => i.id === id
          ).quantity,
        })
        const before = await read()
        expect(before.reservations).toHaveLength(2)
        const payment = getContainer().resolve(Modules.PAYMENT) as any
        const spy = jest
          .spyOn(payment, "createPaymentCollections")
          .mockRejectedValue(new Error("no payments"))

        const [status] = await edit(id, { quantity, unit_price: 500 })
        const calls = spy.mock.calls.length
        spy.mockRestore()

        expect(calls).toEqual(1)
        expect(status).toEqual(500)
        expect(await read()).toEqual(before)
      }
    )
  },
})
