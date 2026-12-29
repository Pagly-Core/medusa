import {
  getVariantsAndItemsWithPrices,
  updateCartWorkflow,
  updateLineItemInCartWorkflow,
} from "@medusajs/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ContainerRegistrationKeys,
  Modules,
  ProductStatus,
} from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"
import { setupTaxStructure } from "../../fixtures"

jest.setTimeout(100000)

const env = {}

// The test handler's rate: one euro is two dollars.
const EUR_IN_USD = 2

medusaIntegrationTestRunner({
  env,
  testSuite: ({ dbConnection, getContainer, api, dbUtils }) => {
    describe("a cart in another of the store's currencies", () => {
      let appContainer
      let storeHeaders
      let usRegion
      let salesChannel
      let usdVariantId
      let eurVariantId

      // One handler per workflow for the whole file; the tests switch it on.
      let convert = false
      // Euros off each unit from three units on, by what the line is priced by.
      let byLine = false
      const calls: any[] = []

      // Reads the variants' euro prices itself: the variants the hook passes
      // carry the fields core prices with, not their price lists.
      const converting = async (input: any, { container }) => {
        calls.push(input)
        if (!convert || !input.variant_ids.length) {
          return new StepResponse(undefined)
        }
        if (byLine) {
          return new StepResponse(
            Object.fromEntries(
              input.lines.map(({ id, context }) => [
                id,
                context.quantity >= 3
                  ? {
                      calculated_amount: 400,
                      original_amount: 600,
                      price_list_type: "sale",
                    }
                  : { calculated_amount: 600 },
              ])
            )
          )
        }
        const { data: variants } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "variant",
            fields: ["id", "prices.amount", "prices.currency_code"],
            filters: { id: input.variant_ids },
          })
        const prices = Object.fromEntries(
          variants.map((variant) => {
            const eur = variant.prices.find((p) => p.currency_code === "eur")
            return [
              variant.id,
              {
                calculated_amount:
                  input.currency_code === "usd"
                    ? eur.amount * EUR_IN_USD
                    : eur.amount,
              },
            ]
          })
        )
        return new StepResponse(prices)
      }

      beforeAll(async () => {
        appContainer = getContainer()

        await createAdminUser(dbConnection, adminHeaders, appContainer)
        const publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey })

        await setupTaxStructure(appContainer.resolve(Modules.TAX))

        const storeModule = appContainer.resolve(Modules.STORE)
        const [store] = await storeModule.listStores()
        await storeModule.updateStores(store.id, {
          supported_currencies: [
            { currency_code: "usd", is_default: true },
            { currency_code: "eur" },
          ],
        })

        const shippingProfile = (
          await api.post(
            `/admin/shipping-profiles`,
            { name: "default", type: "default" },
            adminHeaders
          )
        ).data.shipping_profile

        usRegion = (
          await api.post(
            "/admin/regions",
            { name: "US", currency_code: "usd", countries: ["us"] },
            adminHeaders
          )
        ).data.region

        salesChannel = (
          await api.post(
            "/admin/sales-channels",
            { name: "Webshop" },
            adminHeaders
          )
        ).data.sales_channel

        const product = (currency: string, amount: number, handle: string) =>
          api.post(
            "/admin/products",
            {
              title: handle,
              handle,
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: shippingProfile.id,
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["One"] }],
              variants: [
                {
                  title: "One",
                  options: { Size: "One" },
                  manage_inventory: false,
                  prices: [{ amount, currency_code: currency }],
                },
              ],
            },
            adminHeaders
          )

        usdVariantId = (await product("usd", 1000, "usd-mug")).data.product
          .variants[0].id
        eurVariantId = (await product("eur", 300, "eur-cap")).data.product
          .variants[0].id

        getVariantsAndItemsWithPrices?.hooks?.setMissingPrices?.(converting)
        updateLineItemInCartWorkflow.hooks?.setMissingPrices?.(converting)

        await dbUtils.snapshot()
      })

      beforeEach(() => {
        convert = false
        byLine = false
        calls.length = 0
      })

      const createCart = (body: Record<string, unknown> = {}) =>
        api.post(
          `/store/carts`,
          {
            region_id: usRegion.id,
            sales_channel_id: salesChannel.id,
            ...body,
          },
          storeHeaders
        )

      const addLine = (cartId: string, variantId: string, quantity = 1) =>
        api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: variantId, quantity },
          storeHeaders
        )

      const readCart = async (cartId: string) =>
        (await api.get(`/store/carts/${cartId}`, storeHeaders)).data.cart

      describe("its currency", () => {
        it("may be one the store supports besides the region's", async () => {
          const response = await createCart({ currency_code: "eur" })

          expect(response.status).toEqual(200)
          expect(response.data.cart.currency_code).toEqual("eur")
        })

        it("may not be one the store doesn't support", async () => {
          const error = await createCart({ currency_code: "gbp" }).catch(
            (e) => e
          )

          expect(error.response.status).toEqual(400)
          expect(error.response.data.message).toContain("gbp")
        })

        it("stays on an update that doesn't name it", async () => {
          const cart = (await createCart({ currency_code: "eur" })).data.cart

          await api.post(
            `/store/carts/${cart.id}`,
            { email: "ana@example.com" },
            storeHeaders
          )

          expect((await readCart(cart.id)).currency_code).toEqual("eur")
        })

        it("changes through the update workflow, repricing the lines", async () => {
          const cart = (await createCart({ currency_code: "eur" })).data.cart
          await addLine(cart.id, eurVariantId)

          convert = true
          await updateCartWorkflow(appContainer).run({
            input: { id: cart.id, currency_code: "usd" },
          })

          const updated = await readCart(cart.id)
          expect(updated.currency_code).toEqual("usd")
          expect(updated.items).toEqual([
            expect.objectContaining({ unit_price: 600 }),
          ])
        })

        it("is refused by the update workflow when the store doesn't support it", async () => {
          const cart = (await createCart()).data.cart

          const { errors } = await updateCartWorkflow(appContainer).run({
            input: { id: cart.id, currency_code: "gbp" },
            throwOnError: false,
          })

          expect(errors[0].error.message).toContain("gbp")
        })
      })

      describe("a variant with no price in it", () => {
        it("can't be added without a handler that prices it", async () => {
          const cart = (await createCart()).data.cart

          const error = await addLine(cart.id, eurVariantId).catch((e) => e)

          expect(error.response.status).toEqual(400)
          expect(error.response.data.message).toContain("do not have a price")
        })

        it("is priced by the setMissingPrices hook, which names it", async () => {
          const cart = (await createCart()).data.cart
          convert = true

          const response = await addLine(cart.id, eurVariantId, 2)

          expect(response.status).toEqual(200)
          expect(response.data.cart.items).toEqual([
            expect.objectContaining({ unit_price: 600, quantity: 2 }),
          ])
          // A normal line core reprices, not a custom price: the store
          // response leaves the flag out, so it's read from the cart module.
          const lines = await appContainer
            .resolve(Modules.CART)
            .listLineItems(
              { cart_id: cart.id },
              { select: ["is_custom_price"] }
            )
          expect(lines.map((line) => line.is_custom_price)).toEqual([false])
          expect(
            calls.some((call) => call.variant_ids.includes(eurVariantId))
          ).toBe(true)
        })

        it("is never asked about a variant priced in the cart's currency", async () => {
          const cart = (await createCart()).data.cart
          convert = true

          await addLine(cart.id, usdVariantId)

          expect(
            calls.every((call) => !call.variant_ids.includes(usdVariantId))
          ).toBe(true)
        })

        it("keeps its price through a quantity update", async () => {
          const cart = (await createCart()).data.cart
          convert = true
          const line = (await addLine(cart.id, eurVariantId)).data.cart.items[0]

          const response = await api.post(
            `/store/carts/${cart.id}/line-items/${line.id}`,
            { quantity: 3 },
            storeHeaders
          )

          expect(response.status).toEqual(200)
          expect(response.data.cart.items).toEqual([
            expect.objectContaining({ unit_price: 600, quantity: 3 }),
          ])
        })

        it("may be priced by the line: how many units, and who buys", async () => {
          const cart = (await createCart()).data.cart
          convert = true
          byLine = true
          const update = (id: string, quantity: number) =>
            api.post(
              `/store/carts/${cart.id}/line-items/${id}`,
              { quantity },
              storeHeaders
            )
          const priced = (response) =>
            response.data.cart.items.map((item) => [
              item.quantity,
              item.unit_price,
            ])

          const added = await addLine(cart.id, eurVariantId, 2)
          expect(priced(added)).toEqual([[2, 600]])
          // One more of the same is a third unit, not a first.
          expect(priced(await addLine(cart.id, eurVariantId))).toEqual([
            [3, 400],
          ])
          const [{ id }] = added.data.cart.items
          expect(priced(await update(id, 2))).toEqual([[2, 600]])
          expect(priced(await update(id, 5))).toEqual([[5, 400]])
          expect(calls[calls.length - 1].lines).toEqual([
            {
              id,
              variant_id: eurVariantId,
              context: expect.objectContaining({
                quantity: 5,
                currency_code: "usd",
                region_id: usRegion.id,
              }),
            },
          ])
        })

        it("takes its compare-at price with it, never the other currency's", async () => {
          const cart = (await createCart()).data.cart
          convert = true
          byLine = true
          const compareAt = async () =>
            (
              await appContainer
                .resolve(Modules.CART)
                .listLineItems({ cart_id: cart.id })
            ).map((line) => [
              Number(line.unit_price),
              line.compare_at_unit_price && Number(line.compare_at_unit_price),
            ])

          await addLine(cart.id, eurVariantId, 3)
          expect(await compareAt()).toEqual([[400, 600]])

          await updateCartWorkflow(appContainer).run({
            input: { id: cart.id, currency_code: "eur" },
          })
          expect(await compareAt()).toEqual([[300, null]])
        })

        it("prices two lines of one variant apart", async () => {
          const cart = (await createCart()).data.cart
          convert = true
          byLine = true

          const add = (quantity: number, note: string) =>
            api.post(
              `/store/carts/${cart.id}/line-items`,
              { variant_id: eurVariantId, quantity, metadata: { note } },
              storeHeaders
            )
          await add(1, "one")
          const { items } = (await add(3, "three")).data.cart

          expect(
            Object.fromEntries(
              items.map((item) => [item.quantity, item.unit_price])
            )
          ).toEqual({ 1: 600, 3: 400 })
          await updateCartWorkflow(appContainer).run({
            input: { id: cart.id, currency_code: "eur" },
          })
          await updateCartWorkflow(appContainer).run({
            input: { id: cart.id, currency_code: "usd" },
          })
          expect(
            Object.fromEntries(
              (await readCart(cart.id)).items.map((item) => [
                item.quantity,
                item.unit_price,
              ])
            )
          ).toEqual({ 1: 600, 3: 400 })
        })

        it("sits beside lines priced in the cart's currency, which keep theirs", async () => {
          const cart = (await createCart()).data.cart
          convert = true

          await addLine(cart.id, usdVariantId)
          const response = await addLine(cart.id, eurVariantId)

          const byVariant = Object.fromEntries(
            response.data.cart.items.map((item) => [
              item.variant_id,
              item.unit_price,
            ])
          )
          expect(byVariant).toEqual({
            [usdVariantId]: 1000,
            [eurVariantId]: 600,
          })
        })
      })
    })
  },
})
