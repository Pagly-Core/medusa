import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ProductStatus,
  PromotionStatus,
  PromotionType,
} from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const env = {}
const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

/**
 * A store whose shipping is free from 4.000 in a tax-inclusive region (IVA
 * 22%, prices include it), selling a lamp that ships (2.000) and a gift card
 * that doesn't (3.000). The threshold counts only the items that ship, so a
 * lamp and a gift card (5.000 in the cart, 2.000 that ships) pay shipping.
 */
const FREE_OVER = 4000
const FLAT_PRICE = 500

medusaIntegrationTestRunner({
  env,
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("Store: free shipping over an amount counts only the items that ship", () => {
      let region
      let salesChannel
      let lamp
      let giftCard
      let flatOption
      let calculatedOption
      let workshop
      let pickupOption
      let storeHeaders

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
              is_tax_inclusive: true,
            },
            adminHeaders
          )
        ).data.region

        // The products' uyu prices include IVA too, as the region's do.
        await api.post(
          "/admin/price-preferences",
          { attribute: "currency_code", value: "uyu", is_tax_inclusive: true },
          adminHeaders
        )

        const taxRegion = (
          await api.post(
            "/admin/tax-regions",
            { provider_id: "tp_system", country_code: "uy" },
            adminHeaders
          )
        ).data.tax_region

        await api.post(
          "/admin/tax-rates",
          {
            rate: 22,
            code: "iva",
            name: "IVA",
            is_default: true,
            tax_region_id: taxRegion.id,
          },
          adminHeaders
        )

        const shippingProfile = (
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

        lamp = (
          await api.post(
            "/admin/products",
            {
              title: "Lamp",
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: shippingProfile.id,
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  manage_inventory: false,
                  prices: [{ currency_code: "uyu", amount: 2000 }],
                  options: { Size: "One" },
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        // No shipping profile and no inventory: the line doesn't require shipping.
        giftCard = (
          await api.post(
            "/admin/products",
            {
              title: "Gift card",
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Amount", values: ["3000"] }],
              variants: [
                {
                  title: "3000",
                  manage_inventory: false,
                  prices: [{ currency_code: "uyu", amount: 3000 }],
                  options: { Amount: "3000" },
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        const stockLocation = (
          await api.post(
            `/admin/stock-locations`,
            { name: "Warehouse" },
            adminHeaders
          )
        ).data.stock_location

        await api.post(
          `/admin/stock-locations/${stockLocation.id}/sales-channels`,
          { add: [salesChannel.id] },
          adminHeaders
        )

        const fulfillmentSets = (
          await api.post(
            `/admin/stock-locations/${stockLocation.id}/fulfillment-sets?fields=*fulfillment_sets`,
            { name: "Shipping", type: "shipping" },
            adminHeaders
          )
        ).data.stock_location.fulfillment_sets

        const fulfillmentSet = (
          await api.post(
            `/admin/fulfillment-sets/${fulfillmentSets[0].id}/service-zones`,
            {
              name: "Uruguay",
              geo_zones: [{ type: "country", country_code: "uy" }],
            },
            adminHeaders
          )
        ).data.fulfillment_set

        await api.post(
          `/admin/stock-locations/${stockLocation.id}/fulfillment-providers`,
          {
            add: [
              "manual_test-provider",
              "manual-calculated_test-provider-calculated",
            ],
          },
          adminHeaders
        )

        const optionType = {
          label: "Standard",
          description: "Standard",
          code: "standard",
        }

        flatOption = (
          await api.post(
            `/admin/shipping-options`,
            {
              name: "Home delivery",
              service_zone_id: fulfillmentSet.service_zones[0].id,
              shipping_profile_id: shippingProfile.id,
              provider_id: "manual_test-provider",
              price_type: "flat",
              type: optionType,
              prices: [
                { region_id: region.id, amount: FLAT_PRICE },
                {
                  region_id: region.id,
                  amount: 0,
                  rules: [
                    {
                      operator: "gte",
                      attribute: "item_total",
                      value: FREE_OVER,
                    },
                  ],
                },
              ],
              rules: [],
            },
            adminHeaders
          )
        ).data.shipping_option

        // The test carrier charges 1.5 per item it ships, and nothing once the
        // items total reaches `free_over` (where Pagly's carriers keep it).
        calculatedOption = (
          await api.post(
            `/admin/shipping-options`,
            {
              name: "Carrier",
              service_zone_id: fulfillmentSet.service_zones[0].id,
              shipping_profile_id: shippingProfile.id,
              provider_id: "manual-calculated_test-provider-calculated",
              price_type: "calculated",
              type: optionType,
              data: { free_over: FREE_OVER },
              prices: [],
              rules: [],
            },
            adminHeaders
          )
        ).data.shipping_option

        // A workshop seat (2.500) of a profile the store offers only for
        // pickup at the shop: it needs a pickup method, so it requires
        // shipping, but it is never sent (Albura C-06, "los talleres no se
        // envían").
        const workshopsProfile = (
          await api.post(
            `/admin/shipping-profiles`,
            { name: "Workshops", type: "workshops" },
            adminHeaders
          )
        ).data.shipping_profile

        workshop = (
          await api.post(
            "/admin/products",
            {
              title: "Workshop",
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: workshopsProfile.id,
              options: [{ title: "Seat", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  manage_inventory: false,
                  prices: [{ currency_code: "uyu", amount: 2500 }],
                  options: { Seat: "One" },
                },
              ],
            },
            adminHeaders
          )
        ).data.product

        const pickupSet = (
          await api.post(
            `/admin/stock-locations/${stockLocation.id}/fulfillment-sets?fields=*fulfillment_sets`,
            { name: "Pickup", type: "pickup" },
            adminHeaders
          )
        ).data.stock_location.fulfillment_sets.find(
          (set) => set.type === "pickup"
        )

        const pickupZone = (
          await api.post(
            `/admin/fulfillment-sets/${pickupSet.id}/service-zones`,
            {
              name: "At the shop",
              geo_zones: [{ type: "country", country_code: "uy" }],
            },
            adminHeaders
          )
        ).data.fulfillment_set.service_zones[0]

        pickupOption = (
          await api.post(
            `/admin/shipping-options`,
            {
              name: "Pick up at the shop",
              service_zone_id: pickupZone.id,
              shipping_profile_id: workshopsProfile.id,
              provider_id: "manual_test-provider",
              price_type: "flat",
              type: optionType,
              prices: [{ region_id: region.id, amount: 0 }],
              rules: [],
            },
            adminHeaders
          )
        ).data.shipping_option

        await dbUtils.snapshot()
      })

      const createCart = async (
        items: { variant_id: string; quantity: number }[]
      ) =>
        (
          await api.post(
            `/store/carts`,
            {
              region_id: region.id,
              sales_channel_id: salesChannel.id,
              currency_code: "uyu",
              email: "shopper@example.com",
              shipping_address: { country_code: "uy" },
              items,
            },
            storeHeaders
          )
        ).data.cart

      const lampItem = (quantity = 1) => ({
        variant_id: lamp.variants[0].id,
        quantity,
      })
      const giftCardItem = (quantity = 1) => ({
        variant_id: giftCard.variants[0].id,
        quantity,
      })

      const workshopItem = (quantity = 1) => ({
        variant_id: workshop.variants[0].id,
        quantity,
      })

      const lineOf = (cart, product) =>
        cart.items.find((item) => item.product_id === product.id)

      const optionAmount = async (cartId: string, optionId: string) => {
        const { shipping_options } = (
          await api.get(`/store/shipping-options?cart_id=${cartId}`, storeHeaders)
        ).data

        return shipping_options.find((option) => option.id === optionId)
          ?.amount
      }

      const addMethod = async (cartId: string, optionId: string) =>
        (
          await api.post(
            `/store/carts/${cartId}/shipping-methods?fields=*shipping_methods`,
            { option_id: optionId },
            storeHeaders
          )
        ).data.cart.shipping_methods

      const setQuantity = async (cart, product, quantity: number) =>
        (
          await api.post(
            `/store/carts/${cart.id}/line-items/${lineOf(cart, product).id}?fields=*shipping_methods`,
            { quantity },
            storeHeaders
          )
        ).data.cart

      const calculate = async (cartId: string) =>
        (
          await api.post(
            `/store/shipping-options/${calculatedOption.id}/calculate`,
            { cart_id: cartId, data: {} },
            storeHeaders
          )
        ).data.shipping_option.amount

      // Pagly: a discount says whether it combines with free shipping.
      it.each([
        ["combines from the start", undefined, true],
        ["is charged beside a discount that leaves it out", [], false],
      ])("%s", async (_, combines_with, isFree) => {
        await api.post(
          "/admin/promotions",
          {
            code: "LESS10",
            type: PromotionType.STANDARD,
            status: PromotionStatus.ACTIVE,
            application_method: {
              type: "percentage",
              target_type: "items",
              allocation: "across",
              value: 10,
            },
            metadata: { combines_with },
          },
          adminHeaders
        )
        const cart = await createCart([lampItem(3)])
        await addMethod(cart.id, flatOption.id)
        expect(await optionAmount(cart.id, flatOption.id)).toEqual(0)

        const { shipping_methods, item_total } = (
          await api.post(
            `/store/carts/${cart.id}/promotions?fields=*shipping_methods,item_total`,
            { promo_codes: ["LESS10"] },
            storeHeaders
          )
        ).data.cart

        // 6.000 less 10%: still over the 4.000.
        expect(item_total).toEqual(5400)
        const amount = isFree ? 0 : FLAT_PRICE
        expect(await optionAmount(cart.id, flatOption.id)).toEqual(amount)
        expect(shipping_methods[0].amount).toEqual(amount)
        // 1.5 for each of the three lamps.
        expect(await calculate(cart.id)).toEqual(isFree ? 0 : 4.5)
      })

      it("doesn't count the gift card toward the threshold of the options list", async () => {
        const cart = await createCart([lampItem(), giftCardItem()])

        // The whole cart is over the threshold; what ships isn't.
        expect(cart.item_total).toEqual(5000)
        expect(cart.tax_total).toBeGreaterThan(0)
        expect(lineOf(cart, lamp).requires_shipping).toBe(true)
        expect(lineOf(cart, giftCard).requires_shipping).toBe(false)

        expect(await optionAmount(cart.id, flatOption.id)).toEqual(FLAT_PRICE)
      })

      it("charges the shipping method what the list showed", async () => {
        const cart = await createCart([lampItem(), giftCardItem()])

        expect(await addMethod(cart.id, flatOption.id)).toEqual([
          expect.objectContaining({
            shipping_option_id: flatOption.id,
            amount: FLAT_PRICE,
          }),
        ])
      })

      it("turns free when the items that ship reach the threshold, and back when they drop under it", async () => {
        let cart = await createCart([lampItem(), giftCardItem()])
        await addMethod(cart.id, flatOption.id)

        // 2 lamps: exactly 4.000 that ship.
        cart = await setQuantity(cart, lamp, 2)
        expect(cart.shipping_methods).toEqual([
          expect.objectContaining({ amount: 0 }),
        ])
        expect(await optionAmount(cart.id, flatOption.id)).toEqual(0)

        cart = await setQuantity(cart, lamp, 1)
        expect(cart.shipping_methods).toEqual([
          expect.objectContaining({ amount: FLAT_PRICE }),
        ])

        // More gift cards don't bring it back.
        cart = await setQuantity(cart, giftCard, 3)
        expect(cart.item_total).toEqual(11000)
        expect(cart.shipping_methods).toEqual([
          expect.objectContaining({ amount: FLAT_PRICE }),
        ])
      })

      it("counts the items that ship after their discount", async () => {
        await api.post(
          `/admin/promotions`,
          {
            code: "DIEZ",
            type: PromotionType.STANDARD,
            status: PromotionStatus.ACTIVE,
            is_automatic: false,
            application_method: {
              type: "percentage",
              target_type: "items",
              allocation: "each",
              value: 10,
              max_quantity: 10,
              currency_code: "uyu",
              target_rules: [],
            },
          },
          adminHeaders
        )

        const cart = await createCart([lampItem(2), giftCardItem()])
        expect(await optionAmount(cart.id, flatOption.id)).toEqual(0)

        // 3.600 of lamps and 2.700 of gift card after 10% off.
        const discounted = (
          await api.post(
            `/store/carts/${cart.id}/promotions`,
            { promo_codes: ["DIEZ"] },
            storeHeaders
          )
        ).data.cart
        expect(discounted.item_total).toEqual(6300)

        expect(await optionAmount(cart.id, flatOption.id)).toEqual(FLAT_PRICE)
      })

      const createPromotion = (
        code: string,
        targetType: "items" | "shipping_methods",
        value: number
      ) =>
        api.post(
          `/admin/promotions`,
          {
            code,
            type: PromotionType.STANDARD,
            status: PromotionStatus.ACTIVE,
            is_automatic: false,
            application_method: {
              type: "percentage",
              target_type: targetType,
              allocation: "each",
              value,
              max_quantity: 10,
              currency_code: "uyu",
              target_rules: [],
            },
          },
          adminHeaders
        )

      const cartOf = async (cartId: string) =>
        (
          await api.get(
            `/store/carts/${cartId}?fields=+shipping_total,*shipping_methods`,
            storeHeaders
          )
        ).data.cart

      it("charges shipping again when a code brings what ships under the threshold, and frees it when the code goes", async () => {
        await createPromotion("TREINTA", "items", 30)

        // 2 lamps: 4.000 that ship, so the method is free.
        const cart = await createCart([lampItem(2), giftCardItem()])
        expect(await addMethod(cart.id, flatOption.id)).toEqual([
          expect.objectContaining({ amount: 0 }),
        ])

        // 30% off: 2.800 of lamps ship, under 4.000.
        await api.post(
          `/store/carts/${cart.id}/promotions`,
          { promo_codes: ["TREINTA"] },
          storeHeaders
        )
        let charged = await cartOf(cart.id)
        expect(charged.item_total).toEqual(4900)
        expect(charged.shipping_methods).toEqual([
          expect.objectContaining({ amount: FLAT_PRICE }),
        ])
        expect(charged.shipping_total).toEqual(FLAT_PRICE)

        await api.delete(`/store/carts/${cart.id}/promotions`, {
          ...storeHeaders,
          data: { promo_codes: ["TREINTA"] },
        })
        charged = await cartOf(cart.id)
        expect(charged.shipping_methods).toEqual([
          expect.objectContaining({ amount: 0 }),
        ])
      })

      it("takes a free-shipping code off the shipping it charges again", async () => {
        await createPromotion("TREINTA", "items", 30)
        await createPromotion("ENVIO", "shipping_methods", 100)

        const cart = await createCart([lampItem(2), giftCardItem()])
        await addMethod(cart.id, flatOption.id)

        await api.post(
          `/store/carts/${cart.id}/promotions`,
          { promo_codes: ["TREINTA", "ENVIO"] },
          storeHeaders
        )

        // Shipping is charged again (2.800 ship), and the shipping code takes
        // all of it off, not 100% of the 0 it was.
        const charged = await cartOf(cart.id)
        expect(charged.shipping_methods).toEqual([
          expect.objectContaining({ amount: FLAT_PRICE }),
        ])
        expect(charged.shipping_total).toEqual(0)
      })

      it("prices shipping on a quantity change with the line's new discount, not the one it had", async () => {
        await createPromotion("TREINTA", "items", 30)

        // 4 lamps at 30% off: 5.600 that ship, free.
        let cart = await createCart([lampItem(4), giftCardItem()])
        await api.post(
          `/store/carts/${cart.id}/promotions`,
          { promo_codes: ["TREINTA"] },
          storeHeaders
        )
        await addMethod(cart.id, flatOption.id)
        expect((await cartOf(cart.id)).shipping_methods).toEqual([
          expect.objectContaining({ amount: 0 }),
        ])

        // 3 lamps at 30% off: 4.200, still free. Priced with the 4 lamps'
        // discount (2.400 off 6.000) it would be 3.600 and charged.
        cart = await cartOf(cart.id)
        await setQuantity(cart, lamp, 3)
        const after = await cartOf(cart.id)
        expect(after.item_total).toEqual(6300)
        expect(after.shipping_methods).toEqual([
          expect.objectContaining({ amount: 0 }),
        ])

        // 2 lamps at 30% off: 2.800, charged.
        await setQuantity(after, lamp, 2)
        expect((await cartOf(cart.id)).shipping_methods).toEqual([
          expect.objectContaining({ amount: FLAT_PRICE }),
        ])
      })

      it("counts nothing toward the threshold when nothing in the cart ships", async () => {
        const cart = await createCart([giftCardItem(2)])

        expect(cart.item_total).toEqual(6000)
        expect(await optionAmount(cart.id, flatOption.id)).toEqual(FLAT_PRICE)
      })

      it("gives a carrier's price the items total of what ships, before a pick and once added", async () => {
        const under = await createCart([lampItem(), giftCardItem()])

        // 1 lamp at 1.5: the carrier's own rate, not free.
        expect(await calculate(under.id)).toEqual(1.5)
        expect(
          (
            await api.post(
              `/store/carts/${under.id}/shipping-methods?fields=*shipping_methods`,
              { option_id: calculatedOption.id, data: {} },
              storeHeaders
            )
          ).data.cart.shipping_methods
        ).toEqual([expect.objectContaining({ amount: 1.5 })])

        const over = await createCart([lampItem(2), giftCardItem()])
        expect(await calculate(over.id)).toEqual(0)
      })

      describe("a workshop the store offers only for pickup (Albura C-06)", () => {
        it("doesn't count toward the threshold of the options list", async () => {
          // 4.500 in the cart, 2.000 of it sent.
          const cart = await createCart([lampItem(), workshopItem()])

          expect(cart.item_total).toEqual(4500)
          expect(lineOf(cart, workshop).requires_shipping).toBe(true)

          expect(await optionAmount(cart.id, flatOption.id)).toEqual(FLAT_PRICE)
          // The workshop's own way still shows.
          expect(await optionAmount(cart.id, pickupOption.id)).toEqual(0)
        })

        it("charges the method what the list showed, and a carrier its own rate", async () => {
          const cart = await createCart([lampItem(), workshopItem()])

          expect(await addMethod(cart.id, flatOption.id)).toEqual([
            expect.objectContaining({
              shipping_option_id: flatOption.id,
              amount: FLAT_PRICE,
            }),
          ])
          expect(await calculate(cart.id)).toEqual(1.5)
        })

        it("doesn't turn shipping free when more workshop seats are added", async () => {
          let cart = await createCart([lampItem(), workshopItem()])
          await addMethod(cart.id, flatOption.id)

          cart = await setQuantity(cart, workshop, 3)
          expect(cart.shipping_methods).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                shipping_option_id: flatOption.id,
                amount: FLAT_PRICE,
              }),
            ])
          )
        })

        it("leaves shipping free when what is sent reaches the threshold", async () => {
          const cart = await createCart([lampItem(2), workshopItem()])

          expect(await optionAmount(cart.id, flatOption.id)).toEqual(0)
          expect(await calculate(cart.id)).toEqual(0)
        })
      })
    })
  },
})
