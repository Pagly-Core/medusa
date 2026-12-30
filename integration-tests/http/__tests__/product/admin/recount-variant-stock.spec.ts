import { createProductVariantsDefaultInventoryStep } from "@medusajs/core-flows"
import {
  createStep,
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(300000)

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    let product
    let variant
    let item
    let location
    let profile

    const post = async (path: string, body: object) =>
      (await api.post(`/admin/${path}`, body, adminHeaders)).data

    /** The variant's stock items, and what each has at the location. */
    const stockOf = async (id: string) => {
      const { data } = await api.get(
        `/admin/products/${product.id}/variants/${id}?fields=manage_inventory,inventory_items.required_quantity,inventory_items.inventory.id,inventory_items.inventory.location_levels.stocked_quantity`,
        adminHeaders
      )
      return data.variant
    }

    const itemsWith = async (sku: string) =>
      (await api.get(`/admin/inventory-items?sku=${sku}`, adminHeaders)).data
        .inventory_items

    const count = (manage_inventory: boolean, id = variant.id) =>
      post(`products/${product.id}/variants/${id}`, { manage_inventory })

    beforeEach(async () => {
      await createAdminUser(dbConnection, adminHeaders, getContainer())

      profile = (
        await post("shipping-profiles", { name: "default", type: "default" })
      ).shipping_profile
      location = (await post("stock-locations", { name: "Depósito" }))
        .stock_location
      product = (
        await post("products", {
          title: "Taza",
          shipping_profile_id: profile.id,
          options: [{ title: "Color", values: ["Azul", "Roja"] }],
          variants: ["Azul", "Roja"].map((color) => ({
            title: color,
            sku: `TAZA-${color}`,
            manage_inventory: true,
            prices: [{ currency_code: "usd", amount: 100 }],
            options: { Color: color },
          })),
        })
      ).product
      variant = product.variants.find(({ title }) => title === "Azul")
      item = (await itemsWith("TAZA-Azul"))[0]
      await post(`inventory-items/${item.id}/location-levels`, {
        location_id: location.id,
        stocked_quantity: 7,
      })
    })

    describe("counting a variant's stock again", () => {
      const recounted = async () => {
        expect(await stockOf(variant.id)).toEqual(
          expect.objectContaining({
            manage_inventory: true,
            inventory_items: [
              expect.objectContaining({
                required_quantity: 1,
                inventory: expect.objectContaining({
                  id: item.id,
                  location_levels: [
                    expect.objectContaining({ stocked_quantity: 7 }),
                  ],
                }),
              }),
            ],
          })
        )
        expect(await itemsWith("TAZA-Azul")).toHaveLength(1)
      }

      it("takes up the stock its SKU had, from the variant's page", async () => {
        await count(false)
        expect((await stockOf(variant.id)).inventory_items).toEqual([])

        const again = await count(true).catch((error) => error.response)

        expect(again.data?.message).toBeUndefined()
        await recounted()
      })

      it("does so when the whole product is saved", async () => {
        const save = (manage_inventory: boolean) =>
          post(`products/${product.id}`, {
            variants: product.variants.map(({ id }) => ({
              id,
              manage_inventory,
            })),
          }).catch((error) => error.response)

        await save(false)
        const again = await save(true)

        expect(again.data?.message).toBeUndefined()
        await recounted()
        expect(await itemsWith("TAZA-Roja")).toHaveLength(1)
      })

      it("still makes the item of a SKU nobody has", async () => {
        await count(false)
        await post(`products/${product.id}/variants/${variant.id}`, {
          sku: "TAZA-NUEVA",
          manage_inventory: true,
        })

        const [made] = await itemsWith("TAZA-NUEVA")

        expect((await stockOf(variant.id)).inventory_items).toEqual([
          expect.objectContaining({
            inventory: expect.objectContaining({ id: made.id }),
          }),
        ])
        expect(made.id).not.toBe(item.id)
      })

      it("never takes the stock another variant sells from", async () => {
        const other = product.variants.find(({ title }) => title === "Roja")
        await count(false)
        await post(
          `products/${product.id}/variants/${other.id}/inventory-items`,
          { inventory_item_id: item.id, required_quantity: 1 }
        )

        const again = await count(true).catch((error) => error.response)

        expect(again.status).toBe(400)
        expect(again.data.message).toContain("TAZA-Azul")
        expect(await stockOf(variant.id)).toEqual(
          expect.objectContaining({
            manage_inventory: false,
            inventory_items: [],
          })
        )
      })

      it("never takes what another product's variant left with that SKU", async () => {
        await count(false)
        await api.delete(`/admin/products/${product.id}`, adminHeaders)
        const { product: later } = await post("products", {
          title: "Otra taza",
          shipping_profile_id: profile.id,
          options: [{ title: "Color", values: ["Azul"] }],
          variants: [
            {
              title: "Azul",
              sku: "TAZA-Azul",
              manage_inventory: false,
              prices: [{ currency_code: "usd", amount: 100 }],
              options: { Color: "Azul" },
            },
          ],
        })
        product = later

        const again = await count(true, later.variants[0].id).catch(
          (error) => error.response
        )

        expect(again.status).toBe(400)
        expect(again.data.message).toContain("TAZA-Azul")
        expect((await stockOf(later.variants[0].id)).inventory_items).toEqual(
          []
        )
      })

      it("takes up its stock without a SKU too", async () => {
        const clear = { sku: null }
        await post(`products/${product.id}/variants/${variant.id}`, clear)
        await post(`inventory-items/${item.id}`, clear)
        await count(false)
        await count(true)

        const { inventory_items } = await stockOf(variant.id)

        expect(inventory_items.map(({ inventory }) => inventory.id)).toEqual([
          item.id,
        ])
      })

      it("leaves the stock as it was when what follows fails", async () => {
        await count(false)

        const fail = createStep("test-fail-after-recount", async () => {
          throw new Error("Falló lo que seguía")
        })
        const recount = createWorkflow("test-recount-and-fail", () => {
          createProductVariantsDefaultInventoryStep({
            variantIds: [variant.id],
          })
          return new WorkflowResponse(fail())
        })
        const { errors } = await recount(getContainer()).run({
          throwOnError: false,
        })

        expect(errors[0].error.message).toBe("Falló lo que seguía")
        expect((await stockOf(variant.id)).inventory_items).toEqual([])

        const [left] = (
          await api.get(
            `/admin/inventory-items?sku=TAZA-Azul&fields=id,*location_levels`,
            adminHeaders
          )
        ).data.inventory_items
        expect(left).toEqual(
          expect.objectContaining({
            id: item.id,
            location_levels: [expect.objectContaining({ stocked_quantity: 7 })],
          })
        )
      })
    })
  },
})
