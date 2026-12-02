import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ICartModuleService } from "@medusajs/types"
import { Modules, ProductStatus } from "@medusajs/utils"
import {
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(100000)

const adminHeaders = { headers: { "x-medusa-access-token": "test_token" } }

// Pagly: a cart keeps one shipping and one billing `cart_address` row. Saving
// an address without an id updates the cart's own row in place (a new row was
// inserted on every save, and the old one, with the shopper's name, phone and
// street, was never deleted), and an id that isn't the cart's own is refused.

const shopper = {
  first_name: "Ana",
  last_name: "Pérez",
  phone: "099123456",
  address_1: "Bulevar Artigas 1234",
  city: "Montevideo",
  country_code: "uy",
  postal_code: "11300",
}

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    describe("Store Carts API - cart addresses", () => {
      let storeHeaders
      let cartModule: ICartModuleService
      let uyRegion
      let southRegion
      let salesChannel
      let product

      const createCart = async (body: Record<string, unknown> = {}) =>
        (
          await api.post(
            "/store/carts",
            {
              region_id: uyRegion.id,
              sales_channel_id: salesChannel.id,
              items: [{ variant_id: product.variants[0].id, quantity: 1 }],
              ...body,
            },
            storeHeaders
          )
        ).data.cart

      const updateCart = (id: string, body: Record<string, unknown>) =>
        api.post(`/store/carts/${id}`, body, storeHeaders)

      const allAddresses = async () =>
        (await cartModule.listAddresses({}, { order: { id: "ASC" } })).map(
          ({ created_at, updated_at, deleted_at, ...row }: any) => row
        )

      beforeEach(async () => {
        const appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)
        cartModule = appContainer.resolve(Modules.CART)

        const publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey })

        uyRegion = (
          await api.post(
            "/admin/regions",
            { name: "Uruguay", currency_code: "usd", countries: ["uy"] },
            adminHeaders
          )
        ).data.region

        southRegion = (
          await api.post(
            "/admin/regions",
            { name: "South", currency_code: "usd", countries: ["ar", "cl"] },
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

        const shippingProfile = (
          await api.post(
            "/admin/shipping-profiles",
            { name: "default", type: "default" },
            adminHeaders
          )
        ).data.shipping_profile

        product = (
          await api.post(
            "/admin/products",
            {
              title: "Almohadón",
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: shippingProfile.id,
              sales_channels: [{ id: salesChannel.id }],
              options: [{ title: "Size", values: ["S"] }],
              variants: [
                {
                  title: "S",
                  options: { Size: "S" },
                  manage_inventory: false,
                  prices: [{ amount: 1000, currency_code: "usd" }],
                },
              ],
            },
            adminHeaders
          )
        ).data.product
      })

      it("keeps one shipping and one billing row per cart across repeated saves", async () => {
        const cart = await createCart()
        // A single-country region gives the cart a country-only stub
        const stubId = cart.shipping_address.id
        expect(await allAddresses()).toHaveLength(1)

        let saved
        for (const street of ["Calle 1", "Calle 2", "Calle 3"]) {
          // "Billing same as shipping": both fields carry the same address
          const address = { ...shopper, address_1: street }
          saved = (
            await updateCart(cart.id, {
              shipping_address: address,
              billing_address: address,
            })
          ).data.cart
        }

        const rows = await allAddresses()
        expect(rows).toHaveLength(2)
        expect(saved.shipping_address).toEqual(
          expect.objectContaining({ id: stubId, address_1: "Calle 3" })
        )
        expect(saved.billing_address).toEqual(
          expect.objectContaining({ address_1: "Calle 3", first_name: "Ana" })
        )
        expect(saved.billing_address.id).not.toEqual(stubId)
        expect(rows.map((r) => r.id).sort()).toEqual(
          [stubId, saved.billing_address.id].sort()
        )

        // The rows stay independent: editing billing leaves shipping alone
        const edited = (
          await updateCart(cart.id, {
            billing_address: { ...shopper, address_1: "Oficina 9" },
          })
        ).data.cart
        expect(edited.shipping_address.address_1).toEqual("Calle 3")
        expect(edited.billing_address.address_1).toEqual("Oficina 9")
        expect(await allAddresses()).toHaveLength(2)
      })

      it("refuses another cart's address id and leaves that cart's row untouched", async () => {
        const mine = await createCart({ shipping_address: shopper })
        const theirs = await createCart({
          shipping_address: { ...shopper, first_name: "Luis" },
          billing_address: { ...shopper, first_name: "Luis" },
        })
        const before = await allAddresses()

        for (const [field, id] of [
          ["shipping_address", theirs.shipping_address.id],
          ["billing_address", theirs.billing_address.id],
        ]) {
          const response = await updateCart(mine.id, {
            [field]: { id, first_name: "Mallory", phone: "000" },
          }).catch((e) => e.response)

          expect(response.status).toEqual(400)
          expect(response.data.message).toContain(
            `is not this cart's ${field.replace("_", " ")}`
          )
        }

        expect(await allAddresses()).toEqual(before)

        const after = (await api.get(`/store/carts/${mine.id}`, storeHeaders))
          .data.cart
        expect(after.shipping_address.id).toEqual(mine.shipping_address.id)
        expect(after.billing_address).toBeNull()
      })

      it("refuses an address id on cart creation, so no cart shares another cart's row", async () => {
        const theirs = await createCart({
          shipping_address: { ...shopper, first_name: "Luis" },
          billing_address: { ...shopper, first_name: "Luis" },
        })
        const before = await allAddresses()

        for (const [field, id] of [
          ["shipping_address", theirs.shipping_address.id],
          ["billing_address", theirs.billing_address.id],
        ]) {
          const response = await api
            .post(
              "/store/carts",
              {
                region_id: uyRegion.id,
                sales_channel_id: salesChannel.id,
                [field]: id,
              },
              storeHeaders
            )
            .catch((e) => e.response)

          expect(response.status).toEqual(400)
          expect(response.data.cart).toBeUndefined()
        }

        expect(await allAddresses()).toEqual(before)
      })

      it("still updates the cart's own address by its id", async () => {
        const cart = await createCart({ shipping_address: shopper })

        const updated = (
          await updateCart(cart.id, {
            shipping_address: { id: cart.shipping_address.id, city: "Salto" },
          })
        ).data.cart

        expect(updated.shipping_address).toEqual(
          expect.objectContaining({
            id: cart.shipping_address.id,
            city: "Salto",
            first_name: "Ana",
          })
        )
        expect(await allAddresses()).toHaveLength(1)
      })

      it("reuses the row on a region change and deletes it when the region clears it", async () => {
        const cart = await createCart({ shipping_address: shopper })

        // A multi-country region clears the shipping address
        const south = (await updateCart(cart.id, { region_id: southRegion.id }))
          .data.cart
        expect(south.shipping_address).toBeNull()
        expect(await allAddresses()).toHaveLength(0)

        const withAddress = (
          await updateCart(cart.id, {
            shipping_address: { ...shopper, country_code: "ar" },
          })
        ).data.cart
        const arId = withAddress.shipping_address.id

        // A single-country region resets it to a stub, on the same row
        const back = (await updateCart(cart.id, { region_id: uyRegion.id }))
          .data.cart
        expect(back.shipping_address).toEqual(
          expect.objectContaining({
            id: arId,
            country_code: "uy",
            first_name: null,
            phone: null,
            address_1: null,
          })
        )
        expect(await allAddresses()).toHaveLength(1)
      })

      it("restores the address when a later step of the update fails", async () => {
        const cart = await createCart({ shipping_address: shopper })
        const before = await allAddresses()

        const response = await updateCart(cart.id, {
          shipping_address: { ...shopper, address_1: "Otra calle 55" },
          billing_address: shopper,
          promo_codes: ["DOES_NOT_EXIST"],
        }).catch((e) => e.response)

        expect(response.status).toEqual(400)

        const after = (await api.get(`/store/carts/${cart.id}`, storeHeaders))
          .data.cart
        expect(after.shipping_address).toEqual(
          expect.objectContaining({
            id: cart.shipping_address.id,
            address_1: "Bulevar Artigas 1234",
          })
        )
        expect(after.billing_address).toBeNull()
        expect(await allAddresses()).toEqual(before)
      })

      it("brings back a deleted address under its id when a later step fails", async () => {
        const cart = await createCart({ shipping_address: shopper })
        const before = await allAddresses()

        // The multi-country region clears (deletes) the shipping address
        const response = await updateCart(cart.id, {
          region_id: southRegion.id,
          promo_codes: ["DOES_NOT_EXIST"],
        }).catch((e) => e.response)

        expect(response.status).toEqual(400)

        const after = (await api.get(`/store/carts/${cart.id}`, storeHeaders))
          .data.cart
        expect(after.region_id).toEqual(uyRegion.id)
        expect(after.shipping_address).toEqual(
          expect.objectContaining({
            id: cart.shipping_address.id,
            first_name: "Ana",
            address_1: "Bulevar Artigas 1234",
          })
        )
        expect(await allAddresses()).toEqual(before)
      })
    })
  },
})
