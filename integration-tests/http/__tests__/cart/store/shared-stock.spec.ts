import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductStatus } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

/**
 * Pagly: lines that share stock are added up before they are compared with it.
 * A ring is sold loose and in a set, which has one ring and one box in it.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    let region
    let salesChannel
    let location
    let option
    let ringItem
    let boxItem
    let storeHeaders
    const variants: Record<string, string> = {}

    const admin = async (path: string, body = {}) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data

    const attempt = async (path: string, body = {}, headers = storeHeaders) =>
      await api.post(path, body, headers).catch((e) => e.response)

    const setStock = async (item, stocked_quantity: number) =>
      await admin(`inventory-items/${item.id}/location-levels/${location.id}`, {
        stocked_quantity,
      })

    const makeItem = async (sku: string, stocked_quantity: number) => {
      const { inventory_item } = await admin("inventory-items", { sku })
      await admin(`inventory-items/${inventory_item.id}/location-levels`, {
        location_id: location.id,
        stocked_quantity,
      })

      return inventory_item
    }

    beforeAll(async () => {
      const container = getContainer()
      storeHeaders = generateStoreHeaders({
        publishableKey: await generatePublishableKey(container),
      })
      await createAdminUser(dbConnection, adminHeaders, container)
      ;({ region } = await admin("regions", {
        name: "Uruguay",
        currency_code: "uyu",
        countries: ["uy"],
        payment_providers: ["pp_system_default"],
      }))
      const { shipping_profile } = await admin("shipping-profiles", {
        name: "Default",
        type: "default",
      })
      ;({ sales_channel: salesChannel } = await admin("sales-channels", {
        name: "Online store",
      }))
      ;({ stock_location: location } = await admin("stock-locations", {
        name: "Warehouse",
      }))
      await admin(`stock-locations/${location.id}/sales-channels`, {
        add: [salesChannel.id],
      })
      await admin(`stock-locations/${location.id}/fulfillment-providers`, {
        add: ["manual_test-provider"],
      })
      const { stock_location } = await admin(
        `stock-locations/${location.id}/fulfillment-sets?fields=*fulfillment_sets`,
        { name: "Delivery", type: "shipping" }
      )
      const { fulfillment_set } = await admin(
        `fulfillment-sets/${stock_location.fulfillment_sets[0].id}/service-zones`,
        {
          name: "Uruguay",
          geo_zones: [{ type: "country", country_code: "uy" }],
        }
      )
      ;({ shipping_option: option } = await admin("shipping-options", {
        name: "Delivery",
        service_zone_id: fulfillment_set.service_zones[0].id,
        shipping_profile_id: shipping_profile.id,
        provider_id: "manual_test-provider",
        price_type: "flat",
        type: { label: "Delivery", description: "-", code: "delivery" },
        prices: [{ region_id: region.id, amount: 100 }],
        rules: [],
      }))

      ringItem = await makeItem("ring", 3)
      boxItem = await makeItem("box", 10)

      const { product } = await admin("products", {
        title: "Ring",
        status: ProductStatus.PUBLISHED,
        shipping_profile_id: shipping_profile.id,
        sales_channels: [{ id: salesChannel.id }],
        options: [{ title: "Kind", values: ["ring", "set", "box", "free"] }],
        variants: [
          ["ring", [ringItem]],
          ["set", [ringItem, boxItem]],
          ["box", [boxItem]],
          ["free", null],
        ].map(([kind, items]: any) => ({
          title: kind,
          options: { Kind: kind },
          prices: [{ currency_code: "uyu", amount: 1000 }],
          manage_inventory: !!items,
          ...(items
            ? {
                inventory_items: items.map(({ id }) => ({
                  inventory_item_id: id,
                  required_quantity: 1,
                })),
              }
            : {}),
        })),
      })
      product.variants.forEach(({ title, id }) => (variants[title] = id))

      await dbUtils.snapshot()
    })

    const line = (kind: string, quantity: number, engraving?: string) => ({
      variant_id: variants[kind],
      quantity,
      ...(engraving ? { metadata: { engraving } } : {}),
    })

    const createCart = async (...items: ReturnType<typeof line>[]) =>
      (
        await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            currency_code: "uyu",
            email: "shopper@example.com",
            shipping_address: {
              first_name: "Ana",
              last_name: "Pérez",
              address_1: "Av. Brasil 2500",
              city: "Montevideo",
              country_code: "uy",
              postal_code: "11300",
            },
            items,
          },
          storeHeaders
        )
      ).data.cart

    const getLines = async (cartId: string) =>
      (
        await api.get(`/store/carts/${cartId}`, storeHeaders)
      ).data.cart.items.map(({ quantity }) => quantity)

    const pay = async (cartId: string) => {
      await api.post(
        `/store/carts/${cartId}/shipping-methods`,
        { option_id: option.id },
        storeHeaders
      )
      const { payment_collection } = (
        await api.post(
          `/store/payment-collections`,
          { cart_id: cartId },
          storeHeaders
        )
      ).data
      await api.post(
        `/store/payment-collections/${payment_collection.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        storeHeaders
      )

      return await attempt(`/store/carts/${cartId}/complete`)
    }

    const getReserved = async (item) =>
      (
        await api.get(
          `/admin/inventory-items/${item.id}/location-levels`,
          adminHeaders
        )
      ).data.inventory_levels[0].reserved_quantity

    const REFUSED = [400, "Some variant does not have the required inventory"]
    const said = ({ status, data }) =>
      status === 200 ? [200] : [status, data.message]

    describe("Store: lines that share stock", () => {
      it("refuses a second line of a variant that doesn't fit with the first, and takes one that does", async () => {
        const cart = await createCart(line("ring", 2, "Ana"))
        const add = (quantity: number) =>
          attempt(
            `/store/carts/${cart.id}/line-items`,
            line("ring", quantity, "Eva")
          )

        expect(said(await add(2))).toEqual(REFUSED)
        expect(await getLines(cart.id)).toEqual([2])

        expect(said(await add(1))).toEqual([200])
        expect((await getLines(cart.id)).sort()).toEqual([1, 2])

        // Merged into the second line: a fourth ring all the same.
        expect(said(await add(1))).toEqual(REFUSED)
      })

      it("merges into its line up to the stock, and no further", async () => {
        const cart = await createCart(line("ring", 1))
        const add = (quantity: number) =>
          attempt(`/store/carts/${cart.id}/line-items`, line("ring", quantity))

        expect(said(await add(2))).toEqual([200])
        expect(await getLines(cart.id)).toEqual([3])
        expect(said(await add(1))).toEqual(REFUSED)
      })

      it("counts a set and its own piece together, whichever comes first", async () => {
        await setStock(ringItem, 1)

        for (const [first, second] of [
          ["ring", "set"],
          ["set", "ring"],
        ]) {
          const cart = await createCart(line(first, 1))
          const path = `/store/carts/${cart.id}/line-items`

          expect(said(await attempt(path, line(second, 1)))).toEqual(REFUSED)
          // Neither shares what ran out.
          expect(said(await attempt(path, line("box", 1)))).toEqual([200])
          expect(said(await attempt(path, line("free", 5)))).toEqual([200])
        }
      })

      it("refuses a new cart whose lines don't fit together", async () => {
        const create = (...items) =>
          attempt(`/store/carts`, {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            items,
          })

        expect(
          said(await create(line("ring", 2, "Ana"), line("ring", 2, "Eva")))
        ).toEqual(REFUSED)
        expect(said(await create(line("ring", 2), line("set", 1)))).toEqual([
          200,
        ])
      })

      it("counts the other lines when a quantity goes up, and never refuses one that goes down", async () => {
        const cart = await createCart(
          line("ring", 1, "Ana"),
          line("ring", 1, "Eva"),
          line("set", 1)
        )
        const { id } = cart.items.find((i) => i.metadata?.engraving === "Ana")
        const set = (quantity: number) =>
          attempt(`/store/carts/${cart.id}/line-items/${id}`, { quantity })

        expect(said(await set(2))).toEqual(REFUSED)

        await setStock(ringItem, 5)
        expect(said(await set(3))).toEqual([200])

        // Someone else bought them: the cart is over now.
        await setStock(ringItem, 1)
        expect(said(await set(2))).toEqual([200])
        expect(said(await set(3))).toEqual(REFUSED)
        // An unrelated product still goes in.
        expect(
          said(
            await attempt(`/store/carts/${cart.id}/line-items`, line("box", 1))
          )
        ).toEqual([200])
        expect(
          (
            await api.delete(
              `/store/carts/${cart.id}/line-items/${id}`,
              storeHeaders
            )
          ).status
        ).toEqual(200)
      })

      it("doesn't let a backordered set take the rings from the loose ones", async () => {
        const { product_id } = (
          await api.get(
            `/admin/product-variants?id=${variants.set}`,
            adminHeaders
          )
        ).data.variants[0]
        await admin(`products/${product_id}/variants/${variants.set}`, {
          allow_backorder: true,
        })

        const cart = await createCart(line("set", 9))
        expect(
          said(
            await attempt(`/store/carts/${cart.id}/line-items`, line("ring", 3))
          )
        ).toEqual([200])
        expect((await pay(cart.id)).data.type).toEqual("order")
        expect(await getReserved(ringItem)).toEqual(12)
      })

      it("places the order when the lines are exactly the stock", async () => {
        const cart = await createCart(
          line("ring", 1, "Ana"),
          line("ring", 1, "Eva"),
          line("set", 1)
        )

        expect((await pay(cart.id)).data.type).toEqual("order")
        expect(await getReserved(ringItem)).toEqual(3)
        expect(await getReserved(boxItem)).toEqual(1)
      })

      it.each([
        [
          "two lines of one variant",
          () => [line("ring", 2, "Ana"), line("ring", 1, "Eva")],
        ],
        ["a set and its own piece", () => [line("ring", 2), line("set", 1)]],
      ])(
        "refuses the checkout of %s when together they are over the stock",
        async (_, items) => {
          const cart = await createCart(...items())
          // Enough for each line on its own, not for both.
          await setStock(ringItem, 2)

          const { data } = await pay(cart.id)

          expect(data.type).not.toEqual("order")
          expect(data.error?.message ?? data.message).toEqual(
            `Not enough stock available for item ${ringItem.id} at location ${location.id}`
          )
          expect(await getReserved(ringItem)).toEqual(0)

          const { orders } = (await api.get(`/admin/orders`, adminHeaders)).data
          expect(orders).toEqual([])
          const { payments } = (await api.get(`/admin/payments`, adminHeaders))
            .data
          expect(payments).toEqual([])

          // And goes through once there is stock again.
          await setStock(ringItem, 3)
          expect(
            (await attempt(`/store/carts/${cart.id}/complete`)).data.type
          ).toEqual("order")
        }
      )
    })

    describe("Store: lines that share stock kept in two locations", () => {
      let second

      const setStocks = async (first: number, other: number) => {
        await setStock(ringItem, first)
        await admin(
          `inventory-items/${ringItem.id}/location-levels/${second.id}`,
          { stocked_quantity: other }
        )
      }
      /** What is reserved in the first location, and in the second. */
      const getPlaces = async () => {
        const { inventory_levels } = (
          await api.get(
            `/admin/inventory-items/${ringItem.id}/location-levels`,
            adminHeaders
          )
        ).data

        return [location, second].map(
          ({ id }) =>
            inventory_levels.find((level) => level.location_id === id)
              .reserved_quantity
        )
      }

      beforeEach(async () => {
        ;({ stock_location: second } = await admin("stock-locations", {
          name: "Shop",
        }))
        await admin(`stock-locations/${second.id}/sales-channels`, {
          add: [salesChannel.id],
        })
        await admin(`inventory-items/${ringItem.id}/location-levels`, {
          location_id: second.id,
          stocked_quantity: 3,
        })
      })

      it("places the order with each line where it fits", async () => {
        await setStocks(3, 3)
        const cart = await createCart(
          line("ring", 2, "Ana"),
          line("ring", 2, "Eva")
        )

        expect((await pay(cart.id)).data.type).toEqual("order")
        expect(await getPlaces()).toEqual([2, 2])
      })

      it.each([
        [2, 3, 3, 2],
        [2, 3, 2, 3],
        [3, 2, 3, 2],
        [3, 2, 2, 3],
      ])(
        "places the order of a %s and a %s with %s and %s in them",
        async (ana, eva, first, other) => {
          await setStocks(first, other)
          const cart = await createCart(
            line("ring", ana, "Ana"),
            line("ring", eva, "Eva")
          )

          expect((await pay(cart.id)).data.type).toEqual("order")
          expect(await getPlaces()).toEqual([first, other])
        }
      )

      it("refuses the checkout, with nothing charged, of a line that fits whole in neither", async () => {
        await setStocks(3, 3)
        // Six in all, so the cart takes them, but one is left in each.
        const cart = await createCart(
          line("ring", 2, "Ana"),
          line("ring", 2, "Eva"),
          line("ring", 2, "Ema")
        )

        const { status, data } = await pay(cart.id)

        expect([status, data.message]).toEqual([
          400,
          expect.stringContaining("Not enough stock available for item"),
        ])
        expect(await getPlaces()).toEqual([0, 0])
        const { payments } = (await api.get(`/admin/payments`, adminHeaders))
          .data
        expect(payments).toEqual([])
        const { orders } = (await api.get(`/admin/orders`, adminHeaders)).data
        expect(orders).toEqual([])
      })
    })

    describe("Admin: a draft with lines that share stock", () => {
      it("is converted only when they fit together", async () => {
        const { draft_order } = await admin("draft-orders", {
          email: "shopper@example.com",
          region_id: region.id,
          sales_channel_id: salesChannel.id,
          shipping_address: { country_code: "uy" },
          items: [line("ring", 2, "Ana"), line("set", 1)],
        })
        await setStock(ringItem, 2)
        const convert = () =>
          attempt(
            `/admin/draft-orders/${draft_order.id}/convert-to-order`,
            {},
            adminHeaders
          )

        const { status, data } = await convert()
        expect([status, data.message]).toEqual([
          400,
          `Not enough stock available for item ${ringItem.id} at location ${location.id}`,
        ])
        expect(await getReserved(ringItem)).toEqual(0)

        await setStock(ringItem, 3)
        expect((await convert()).status).toEqual(200)
        expect(await getReserved(ringItem)).toEqual(3)
      })
    })
  },
})
