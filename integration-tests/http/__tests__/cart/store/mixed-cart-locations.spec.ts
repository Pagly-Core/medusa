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
 * Albura's mixed cart: a store with two locations. Workshops are on their own
 * profile ("Talleres") and are only picked up at the Showroom; cushions are on
 * the default profile and delivered home from the Depósito. A cart with a
 * workshop and a cushion must be offered both options as available, and the
 * order must reserve and fulfil each item at its own option's location.
 */
medusaIntegrationTestRunner({
  env,
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Store: a cart of several profiles at several locations", () => {
      let region
      let salesChannel
      let showroom
      let deposito
      let workshop
      let cushion
      let workshopPickup
      let homeDelivery
      let storeHeaders
      const inventoryItemIds: Record<string, string> = {}

      const makeLocation = async (
        name: string,
        type: "pickup" | "shipping"
      ) => {
        const location = (
          await api.post(`/admin/stock-locations`, { name }, adminHeaders)
        ).data.stock_location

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
              // Service zone names are unique across the store.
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

      const makeProduct = async (
        title: string,
        sku: string,
        profileId: string
      ) => {
        const product = (
          await api.post(
            "/admin/products",
            {
              title,
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: profileId,
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  sku,
                  manage_inventory: true,
                  prices: [{ currency_code: "uyu", amount: 1000 }],
                  options: { Size: "One" },
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        inventoryItemIds[product.id] = (
          await api.get(`/admin/inventory-items?sku=${sku}`, adminHeaders)
        ).data.inventory_items[0].id

        return product
      }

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

        const talleres = (
          await api.post(
            `/admin/shipping-profiles`,
            { name: "Talleres", type: "talleres" },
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

        // The Showroom is made first, so its stock levels come first too.
        const showroomSetup = await makeLocation("Showroom", "pickup")
        const depositoSetup = await makeLocation("Depósito", "shipping")
        showroom = showroomSetup.location
        deposito = depositoSetup.location

        workshopPickup = await makeOption(
          "Retiro en Showroom",
          showroomSetup.serviceZoneId,
          talleres.id,
          0
        )
        homeDelivery = await makeOption(
          "Envío a domicilio",
          depositoSetup.serviceZoneId,
          defaultProfile.id,
          500
        )

        workshop = await makeProduct("Taller de cerámica", "WS-1", talleres.id)
        cushion = await makeProduct("Almohadón de lino", "CU-1", defaultProfile.id)

        await dbUtils.snapshot()
      })

      const stock = async (product, levels: [any, number][]) => {
        await api.post(
          `/admin/inventory-items/${inventoryItemIds[product.id]}/location-levels/batch`,
          {
            create: levels.map(([location, stocked_quantity]) => ({
              location_id: location.id,
              stocked_quantity,
            })),
          },
          adminHeaders
        )
      }

      const createMixedCart = async () =>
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
              items: [
                { variant_id: workshop.variants[0].id, quantity: 1 },
                { variant_id: cushion.variants[0].id, quantity: 1 },
              ],
            },
            storeHeaders
          )
        ).data.cart

      const insufficientByOption = async (cartId: string) => {
        const { shipping_options } = (
          await api.get(`/store/shipping-options?cart_id=${cartId}`, storeHeaders)
        ).data

        return Object.fromEntries(
          shipping_options.map((option) => [
            option.id,
            option.insufficient_inventory,
          ])
        )
      }

      const placeOrder = async (cartId: string) => {
        for (const option of [workshopPickup, homeDelivery]) {
          await api.post(
            `/store/carts/${cartId}/shipping-methods`,
            { option_id: option.id },
            storeHeaders
          )
        }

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

      const lineOf = (order, product) =>
        order.items.find((item) => item.product_id === product.id)

      const reservationLocationOf = async (lineItemId: string) => {
        const { reservations } = (
          await api.get(
            `/admin/reservations?line_item_id=${lineItemId}`,
            adminHeaders
          )
        ).data

        return reservations.map((reservation) => reservation.location_id)
      }

      const levelOf = async (product, location) => {
        const { inventory_levels } = (
          await api.get(
            `/admin/inventory-items/${inventoryItemIds[product.id]}/location-levels?location_id=${location.id}`,
            adminHeaders
          )
        ).data

        return {
          stocked: inventory_levels[0].stocked_quantity,
          reserved: inventory_levels[0].reserved_quantity,
        }
      }

      it("offers the workshop pickup and home delivery as available when each item is stocked at its own option's location", async () => {
        await stock(workshop, [[showroom, 8]])
        await stock(cushion, [[deposito, 5]])

        const cart = await createMixedCart()

        expect(await insufficientByOption(cart.id)).toEqual({
          [workshopPickup.id]: false,
          [homeDelivery.id]: false,
        })
      })

      // Decision 2026-12-03 (N-67): a pickup point hands over stock any of
      // the channel's locations holds, so the workshop's seats at the
      // Depósito make the Showroom pickup available.
      it("offers the workshop pickup when the workshop's seats are only at the Depósito", async () => {
        await stock(workshop, [
          [showroom, 0],
          [deposito, 8],
        ])
        await stock(cushion, [[deposito, 5]])

        const cart = await createMixedCart()

        expect(await insufficientByOption(cart.id)).toEqual({
          [workshopPickup.id]: false,
          [homeDelivery.id]: false,
        })
      })

      it("still flags the workshop pickup when no location holds its seats", async () => {
        await stock(workshop, [
          [showroom, 0],
          [deposito, 1],
        ])
        await stock(cushion, [[deposito, 5]])

        // A cart takes only what some location has: the last seat goes after.
        const cart = await createMixedCart()
        await api.post(
          `/admin/inventory-items/${inventoryItemIds[workshop.id]}/location-levels/${deposito.id}`,
          { stocked_quantity: 0 },
          adminHeaders
        )

        expect(await insufficientByOption(cart.id)).toEqual({
          [workshopPickup.id]: true,
          [homeDelivery.id]: false,
        })
      })

      it("places the order, reserving and fulfilling each item at its own option's location", async () => {
        await stock(workshop, [[showroom, 8]])
        await stock(cushion, [[deposito, 5]])

        const order = await placeOrder((await createMixedCart()).id)
        const workshopLine = lineOf(order, workshop)
        const cushionLine = lineOf(order, cushion)

        expect(await reservationLocationOf(workshopLine.id)).toEqual([
          showroom.id,
        ])
        expect(await reservationLocationOf(cushionLine.id)).toEqual([
          deposito.id,
        ])

        await api.post(
          `/admin/orders/${order.id}/fulfillments`,
          {
            items: [{ id: workshopLine.id, quantity: 1 }],
            // As the dashboard's form: the location, then an option there.
            location_id: showroom.id,
            shipping_option_id: workshopPickup.id,
          },
          adminHeaders
        )
        await api.post(
          `/admin/orders/${order.id}/fulfillments`,
          {
            items: [{ id: cushionLine.id, quantity: 1 }],
            location_id: deposito.id,
            shipping_option_id: homeDelivery.id,
          },
          adminHeaders
        )

        expect(await levelOf(workshop, showroom)).toEqual({
          stocked: 7,
          reserved: 0,
        })
        expect(await levelOf(cushion, deposito)).toEqual({
          stocked: 4,
          reserved: 0,
        })
      })

      it("reserves each item at its own option's location when both are stocked at both places, and fulfils it from there", async () => {
        await stock(workshop, [
          [showroom, 10],
          [deposito, 10],
        ])
        await stock(cushion, [
          [showroom, 10],
          [deposito, 10],
        ])

        const cart = await createMixedCart()

        expect(await insufficientByOption(cart.id)).toEqual({
          [workshopPickup.id]: false,
          [homeDelivery.id]: false,
        })

        const order = await placeOrder(cart.id)
        const workshopLine = lineOf(order, workshop)
        const cushionLine = lineOf(order, cushion)

        expect(await reservationLocationOf(workshopLine.id)).toEqual([
          showroom.id,
        ])
        expect(await reservationLocationOf(cushionLine.id)).toEqual([
          deposito.id,
        ])

        await api.post(
          `/admin/orders/${order.id}/fulfillments`,
          {
            items: [{ id: cushionLine.id, quantity: 1 }],
            location_id: deposito.id,
            shipping_option_id: homeDelivery.id,
          },
          adminHeaders
        )

        expect(await levelOf(cushion, deposito)).toEqual({
          stocked: 9,
          reserved: 0,
        })
        expect(await levelOf(cushion, showroom)).toEqual({
          stocked: 10,
          reserved: 0,
        })
      })
    })
  },
})
