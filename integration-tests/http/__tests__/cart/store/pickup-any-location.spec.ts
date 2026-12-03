import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductStatus } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const env = {}
const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

/**
 * Pagly (decision 2026-12-03, Albura N-67): a pickup point hands over what
 * any of the store's locations holds. Albura keeps every product at the
 * Depósito and lets shoppers collect at the Showroom, which holds nothing.
 * The pickup is offered when some location of the cart's sales channel can
 * reserve each item; the order reserves where the stock is, and fulfilling
 * it at the pickup point takes the stock out of that location.
 */
medusaIntegrationTestRunner({
  env,
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Store: a pickup point counts stock at any of the store's locations", () => {
      let region
      let salesChannel
      let showroom
      let deposito
      let elsewhere
      let bodega
      let cushion
      let showroomPickup
      let homeDelivery
      let storeHeaders
      let inventoryItemId: string

      const makeLocation = async (
        name: string,
        type: "pickup" | "shipping" | null
      ) => {
        const location = (
          await api.post(`/admin/stock-locations`, { name }, adminHeaders)
        ).data.stock_location

        if (!type) {
          return { location, serviceZoneId: undefined }
        }

        await api.post(
          `/admin/stock-locations/${location.id}/sales-channels`,
          { add: [salesChannel.id] },
          adminHeaders
        )

        await api.post(
          `/admin/stock-locations/${location.id}/fulfillment-providers`,
          { add: ["manual_test-provider"] },
          adminHeaders
        )

        const fulfillmentSets = (
          await api.post(
            `/admin/stock-locations/${location.id}/fulfillment-sets?fields=*fulfillment_sets`,
            { name: `${name} ${type}`, type },
            adminHeaders
          )
        ).data.stock_location.fulfillment_sets

        const fulfillmentSet = (
          await api.post(
            `/admin/fulfillment-sets/${fulfillmentSets[0].id}/service-zones`,
            {
              name: `${name} Uruguay`,
              geo_zones: [{ type: "country", country_code: "uy" }],
            },
            adminHeaders
          )
        ).data.fulfillment_set

        return { location, serviceZoneId: fulfillmentSet.service_zones[0].id }
      }

      const makeOption = async (
        name: string,
        serviceZoneId: string,
        profileId: string,
        amount: number
      ) =>
        (
          await api.post(
            `/admin/shipping-options`,
            {
              name,
              service_zone_id: serviceZoneId,
              shipping_profile_id: profileId,
              provider_id: "manual_test-provider",
              price_type: "flat",
              type: { label: name, description: name, code: name },
              prices: [{ region_id: region.id, amount }],
              rules: [],
            },
            adminHeaders
          )
        ).data.shipping_option

      beforeAll(async () => {
        const appContainer = getContainer()
        const publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey })

        await createAdminUser(dbConnection, adminHeaders, appContainer)

        region = (
          await api.post(
            "/admin/regions",
            {
              name: "Uruguay",
              currency_code: "uyu",
              countries: ["uy"],
              payment_providers: ["pp_system_default"],
            },
            adminHeaders
          )
        ).data.region

        const defaultProfile = (
          await api.post(
            `/admin/shipping-profiles`,
            { name: "Default", type: "default" },
            adminHeaders
          )
        ).data.shipping_profile

        salesChannel = (
          await api.post(
            "/admin/sales-channels",
            { name: "Online store" },
            adminHeaders
          )
        ).data.sales_channel

        // The Showroom is made first, so it comes first among the channel's
        // locations: nothing below passes by luck of order.
        const showroomSetup = await makeLocation("Showroom", "pickup")
        const depositoSetup = await makeLocation("Depósito", "shipping")
        // A location of the store outside the cart's sales channel.
        elsewhere = (await makeLocation("Otra tienda", null)).location
        // A storeroom of the channel with no fulfilment set or provider.
        bodega = (await makeLocation("Bodega", null)).location
        await api.post(
          `/admin/stock-locations/${bodega.id}/sales-channels`,
          { add: [salesChannel.id] },
          adminHeaders
        )
        showroom = showroomSetup.location
        deposito = depositoSetup.location

        showroomPickup = await makeOption(
          "Retiro en Showroom",
          showroomSetup.serviceZoneId!,
          defaultProfile.id,
          0
        )
        homeDelivery = await makeOption(
          "Envío a domicilio",
          depositoSetup.serviceZoneId!,
          defaultProfile.id,
          500
        )

        cushion = (
          await api.post(
            "/admin/products",
            {
              title: "Almohadón de lino",
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: defaultProfile.id,
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  sku: "CU-1",
                  manage_inventory: true,
                  prices: [{ currency_code: "uyu", amount: 1000 }],
                  options: { Size: "One" },
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        inventoryItemId = (
          await api.get(`/admin/inventory-items?sku=CU-1`, adminHeaders)
        ).data.inventory_items[0].id

        await dbUtils.snapshot()
      })

      const stock = async (levels: [any, number][]) => {
        await api.post(
          `/admin/inventory-items/${inventoryItemId}/location-levels/batch`,
          {
            create: levels.map(([location, stocked_quantity]) => ({
              location_id: location.id,
              stocked_quantity,
            })),
          },
          adminHeaders
        )
      }

      // A cart takes only what some location has, so stock it is emptied
      // after the cart is made.
      const setStocked = async (location, stocked_quantity: number) => {
        await api.post(
          `/admin/inventory-items/${inventoryItemId}/location-levels/${location.id}`,
          { stocked_quantity },
          adminHeaders
        )
      }

      const createCart = async (quantity = 1) =>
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
              items: [{ variant_id: cushion.variants[0].id, quantity }],
            },
            storeHeaders
          )
        ).data.cart

      const insufficientByOption = async (cartId: string) => {
        const { shipping_options } = (
          await api.get(
            `/store/shipping-options?cart_id=${cartId}`,
            storeHeaders
          )
        ).data

        return Object.fromEntries(
          shipping_options.map((option) => [
            option.id,
            option.insufficient_inventory,
          ])
        )
      }

      const placePickupOrder = async (cartId: string) => {
        await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: showroomPickup.id },
          storeHeaders
        )

        const paymentCollection = (
          await api.post(
            `/store/payment-collections`,
            { cart_id: cartId },
            storeHeaders
          )
        ).data.payment_collection

        await api.post(
          `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        const response = await api.post(
          `/store/carts/${cartId}/complete`,
          {},
          storeHeaders
        )

        expect(response.data.type).toEqual("order")

        return response.data.order
      }

      const reservationLocationsOf = async (lineItemId: string) => {
        const { reservations } = (
          await api.get(
            `/admin/reservations?line_item_id=${lineItemId}`,
            adminHeaders
          )
        ).data

        return reservations.map((reservation) => reservation.location_id)
      }

      const levelAt = async (location) => {
        const { inventory_levels } = (
          await api.get(
            `/admin/inventory-items/${inventoryItemId}/location-levels?location_id=${location.id}`,
            adminHeaders
          )
        ).data

        return inventory_levels[0]
          ? {
              stocked: inventory_levels[0].stocked_quantity,
              reserved: inventory_levels[0].reserved_quantity,
            }
          : null
      }

      // As the dashboard's form sends it: the option's location, then the
      // option there.
      const fulfilAtShowroom = async (order) => {
        await api.post(
          `/admin/orders/${order.id}/fulfillments`,
          {
            items: [{ id: order.items[0].id, quantity: 1 }],
            location_id: showroom.id,
            shipping_option_id: showroomPickup.id,
          },
          adminHeaders
        )

        return (
          await api.get(
            `/admin/orders/${order.id}?fields=*fulfillments`,
            adminHeaders
          )
        ).data.order.fulfillments
      }

      describe("the options offered", () => {
        it("offers the Showroom pickup when the stock is only at the Depósito (the Showroom has no level)", async () => {
          await stock([[deposito, 5]])

          const cart = await createCart()

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: false,
            [homeDelivery.id]: false,
          })
        })

        it("offers the Showroom pickup when the Showroom's level is 0 and the Depósito has stock", async () => {
          await stock([
            [showroom, 0],
            [deposito, 5],
          ])

          const cart = await createCart()

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: false,
            [homeDelivery.id]: false,
          })
        })

        it("still flags the pickup (and the delivery) when no location has the stock", async () => {
          await stock([
            [showroom, 0],
            [deposito, 1],
          ])

          const cart = await createCart()
          await setStocked(deposito, 0)

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: true,
            [homeDelivery.id]: true,
          })
        })

        it("doesn't count a location outside the cart's sales channel", async () => {
          await stock([
            [deposito, 1],
            [elsewhere, 10],
          ])

          const cart = await createCart()
          await setStocked(deposito, 0)

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: true,
            [homeDelivery.id]: true,
          })
        })

        it("still flags a delivery from a location without the stock (only pickups count every location)", async () => {
          await stock([
            [showroom, 5],
            [deposito, 0],
          ])

          const cart = await createCart()

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: false,
            [homeDelivery.id]: true,
          })
        })

        it("flags the pickup when the quantity is only there split across locations, as no reservation splits a line", async () => {
          await stock([
            [showroom, 3],
            [deposito, 2],
          ])

          const cart = await createCart(5)

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: true,
            [homeDelivery.id]: true,
          })

          // What the flag promises: the order can't reserve it either.
          await api.post(
            `/store/carts/${cart.id}/shipping-methods`,
            { option_id: showroomPickup.id },
            storeHeaders
          )
          const paymentCollection = (
            await api.post(
              `/store/payment-collections`,
              { cart_id: cart.id },
              storeHeaders
            )
          ).data.payment_collection
          await api.post(
            `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
            { provider_id: "pp_system_default" },
            storeHeaders
          )
          const completion = await api
            .post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
            .catch((error) => error.response)

          expect(completion.data.type).not.toEqual("order")
        })
      })

      describe("the order and its fulfilment", () => {
        it("reserves at the Depósito, and fulfilling at the Showroom takes the stock out of the Depósito", async () => {
          await stock([[deposito, 5]])

          const order = await placePickupOrder((await createCart()).id)

          expect(await reservationLocationsOf(order.items[0].id)).toEqual([
            deposito.id,
          ])

          const fulfillments = await fulfilAtShowroom(order)

          expect(fulfillments).toHaveLength(1)
          // The fulfilment is where the stock left from; the pickup point
          // stays the order's shipping method.
          expect(fulfillments[0].location_id).toEqual(deposito.id)
          expect(fulfillments[0].shipping_option_id).toEqual(showroomPickup.id)
          expect(await levelAt(deposito)).toEqual({ stocked: 4, reserved: 0 })
          expect(await levelAt(showroom)).toBeNull()
        })

        it("does the same when the Showroom has a level of 0", async () => {
          await stock([
            [showroom, 0],
            [deposito, 5],
          ])

          const order = await placePickupOrder((await createCart()).id)
          const fulfillments = await fulfilAtShowroom(order)

          expect(fulfillments[0].location_id).toEqual(deposito.id)
          expect(await levelAt(deposito)).toEqual({ stocked: 4, reserved: 0 })
          expect(await levelAt(showroom)).toEqual({ stocked: 0, reserved: 0 })
        })

        it("puts the stock back at the Depósito when that fulfilment is canceled", async () => {
          await stock([[deposito, 5]])

          const order = await placePickupOrder((await createCart()).id)
          const [fulfillment] = await fulfilAtShowroom(order)

          await api.post(
            `/admin/orders/${order.id}/fulfillments/${fulfillment.id}/cancel`,
            {},
            adminHeaders
          )

          expect(await levelAt(deposito)).toEqual({ stocked: 5, reserved: 1 })
          expect(await levelAt(showroom)).toBeNull()
          expect(await reservationLocationsOf(order.items[0].id)).toEqual([
            deposito.id,
          ])
        })

        it("fulfils from a storeroom of the channel that ships nothing itself", async () => {
          await stock([[bodega, 5]])

          const cart = await createCart()

          expect(await insufficientByOption(cart.id)).toEqual({
            [showroomPickup.id]: false,
            [homeDelivery.id]: true,
          })

          const order = await placePickupOrder(cart.id)

          expect(await reservationLocationsOf(order.items[0].id)).toEqual([
            bodega.id,
          ])

          const fulfillments = await fulfilAtShowroom(order)

          expect(fulfillments[0].location_id).toEqual(bodega.id)
          expect(await levelAt(bodega)).toEqual({ stocked: 4, reserved: 0 })
        })

        it("keeps reserving and fulfilling at the Showroom when it has the stock", async () => {
          await stock([
            [showroom, 5],
            [deposito, 5],
          ])

          const order = await placePickupOrder((await createCart()).id)

          expect(await reservationLocationsOf(order.items[0].id)).toEqual([
            showroom.id,
          ])

          const fulfillments = await fulfilAtShowroom(order)

          expect(fulfillments[0].location_id).toEqual(showroom.id)
          expect(await levelAt(showroom)).toEqual({ stocked: 4, reserved: 0 })
          expect(await levelAt(deposito)).toEqual({ stocked: 5, reserved: 0 })
        })
      })
    })
  },
})
