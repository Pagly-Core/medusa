import { createProductVariantsWorkflow } from "@medusajs/core-flows"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../../helpers/create-admin-user"

jest.setTimeout(50000)

const inventoryFields = {
  fields:
    "variants.title,variants.sku,variants.inventory_items.inventory.id,variants.inventory_items.inventory.title,variants.inventory_items.inventory.description,variants.inventory_items.inventory.sku",
}

const itemOf = (product, variantTitle: string) => {
  const variant = product.variants.find((v) => v.title === variantTitle)

  expect(variant.inventory_items).toHaveLength(1)

  return variant.inventory_items[0].inventory
}

medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    let shippingProfile

    beforeEach(async () => {
      await createAdminUser(dbConnection, adminHeaders, getContainer())

      shippingProfile = (
        await api.post(
          `/admin/shipping-profiles`,
          { name: "default", type: "default" },
          adminHeaders
        )
      ).data.shipping_profile
    })

    // The dashboard's create form gives a product in one version these names.
    const oneVersionProduct = (overrides = {}) => ({
      title: "Taza de cerámica",
      shipping_profile_id: shippingProfile.id,
      options: [{ title: "Default option", values: ["Default option value"] }],
      variants: [
        {
          title: "Default variant",
          manage_inventory: true,
          prices: [{ currency_code: "usd", amount: 100 }],
          options: { "Default option": "Default option value" },
        },
      ],
      ...overrides,
    })

    const remera = (overrides = {}) => ({
      title: "Remera básica",
      shipping_profile_id: shippingProfile.id,
      options: [
        { title: "Talle", values: ["S", "M", "L"] },
        { title: "Color", values: ["Blanco", "Negro"] },
      ],
      variants: [
        {
          title: "S / Blanco",
          manage_inventory: true,
          prices: [{ currency_code: "usd", amount: 100 }],
          options: { Talle: "S", Color: "Blanco" },
        },
        {
          title: "M / Negro",
          manage_inventory: true,
          prices: [{ currency_code: "usd", amount: 100 }],
          options: { Talle: "M", Color: "Negro" },
        },
      ],
      ...overrides,
    })

    const getProduct = async (id: string) =>
      (
        await api.get(`/admin/products/${id}`, {
          ...adminHeaders,
          params: inventoryFields,
        })
      ).data.product

    describe("the inventory item made for a variant that manages inventory", () => {
      it("is named after a product in one version", async () => {
        const product = (
          await api.post("/admin/products", oneVersionProduct(), {
            ...adminHeaders,
            params: inventoryFields,
          })
        ).data.product

        const item = itemOf(product, "Default variant")

        expect(item.title).toEqual("Taza de cerámica")
        expect(item.description).toEqual("Taza de cerámica")
      })

      it("shows the product's name on the inventory list and detail", async () => {
        const product = (
          await api.post("/admin/products", oneVersionProduct(), {
            ...adminHeaders,
            params: inventoryFields,
          })
        ).data.product

        const { id } = itemOf(product, "Default variant")

        const detail = (
          await api.get(`/admin/inventory-items/${id}`, adminHeaders)
        ).data.inventory_item

        expect(detail.title).toEqual("Taza de cerámica")

        const list = (
          await api.get(`/admin/inventory-items?q=Taza`, adminHeaders)
        ).data.inventory_items

        expect(list.map((i) => i.title)).toEqual(["Taza de cerámica"])
      })

      it("adds a named variant's title after the product's", async () => {
        const product = (
          await api.post("/admin/products", remera(), {
            ...adminHeaders,
            params: inventoryFields,
          })
        ).data.product

        expect(itemOf(product, "S / Blanco").title).toEqual(
          "Remera básica · S / Blanco"
        )
        expect(itemOf(product, "M / Negro").title).toEqual(
          "Remera básica · M / Negro"
        )
      })

      it("is named after the product when a variant is added to it", async () => {
        const created = (
          await api.post("/admin/products", remera(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}/variants`,
          {
            title: "L / Blanco",
            manage_inventory: true,
            prices: [{ currency_code: "usd", amount: 100 }],
            options: { Talle: "L", Color: "Blanco" },
          },
          adminHeaders
        )

        const product = await getProduct(created.id)

        expect(itemOf(product, "L / Blanco").title).toEqual(
          "Remera básica · L / Blanco"
        )
      })

      it("is named after the product when variants are added in a batch", async () => {
        const created = (
          await api.post("/admin/products", remera(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}/variants/batch`,
          {
            create: [
              {
                title: "L / Negro",
                manage_inventory: true,
                prices: [{ currency_code: "usd", amount: 100 }],
                options: { Talle: "L", Color: "Negro" },
              },
            ],
          },
          adminHeaders
        )

        const product = await getProduct(created.id)

        expect(itemOf(product, "L / Negro").title).toEqual(
          "Remera básica · L / Negro"
        )
      })

      it("is named after the product when a variant starts managing inventory", async () => {
        const created = (
          await api.post(
            "/admin/products",
            oneVersionProduct({
              variants: [
                {
                  ...oneVersionProduct().variants[0],
                  manage_inventory: false,
                },
              ],
            }),
            adminHeaders
          )
        ).data.product

        await api.post(
          `/admin/products/${created.id}/variants/${created.variants[0].id}`,
          { manage_inventory: true },
          adminHeaders
        )

        const product = await getProduct(created.id)

        expect(itemOf(product, "Default variant").title).toEqual(
          "Taza de cerámica"
        )
      })

      it("is named after the product when the product update turns inventory on", async () => {
        const created = (
          await api.post(
            "/admin/products",
            oneVersionProduct({
              variants: [
                {
                  ...oneVersionProduct().variants[0],
                  manage_inventory: false,
                },
              ],
            }),
            adminHeaders
          )
        ).data.product

        await api.post(
          `/admin/products/${created.id}`,
          {
            variants: [{ id: created.variants[0].id, manage_inventory: true }],
          },
          adminHeaders
        )

        const product = await getProduct(created.id)

        expect(itemOf(product, "Default variant").title).toEqual(
          "Taza de cerámica"
        )
      })
    })

    describe("the default inventory item's name when names change", () => {
      it("follows a one-version product's new name", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}`,
          { title: "Taza esmaltada" },
          adminHeaders
        )

        const item = itemOf(await getProduct(created.id), "Default variant")

        expect(item.title).toEqual("Taza esmaltada")
        expect(item.description).toEqual("Taza esmaltada")
      })

      it("follows the product's new name for a named variant", async () => {
        const created = (
          await api.post("/admin/products", remera(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}`,
          { title: "Remera de lino" },
          adminHeaders
        )

        const product = await getProduct(created.id)

        expect(itemOf(product, "S / Blanco").title).toEqual(
          "Remera de lino · S / Blanco"
        )
        expect(itemOf(product, "M / Negro").title).toEqual(
          "Remera de lino · M / Negro"
        )
      })

      it("follows a variant's new name", async () => {
        const created = (
          await api.post("/admin/products", remera(), adminHeaders)
        ).data.product
        const variant = created.variants.find((v) => v.title === "S / Blanco")

        await api.post(
          `/admin/products/${created.id}/variants/${variant.id}`,
          { title: "S / Crudo" },
          adminHeaders
        )

        expect(itemOf(await getProduct(created.id), "S / Crudo").title).toEqual(
          "Remera básica · S / Crudo"
        )
      })

      it("adds the title a one-version product's variant gets", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}/variants/${created.variants[0].id}`,
          { title: "250 ml" },
          adminHeaders
        )

        expect(itemOf(await getProduct(created.id), "250 ml").title).toEqual(
          "Taza de cerámica · 250 ml"
        )
      })

      it("follows a variant renamed through the product update", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}`,
          { variants: [{ id: created.variants[0].id, title: "250 ml" }] },
          adminHeaders
        )

        expect(itemOf(await getProduct(created.id), "250 ml").title).toEqual(
          "Taza de cerámica · 250 ml"
        )
      })

      it("follows variants renamed in a batch", async () => {
        const created = (
          await api.post("/admin/products", remera(), adminHeaders)
        ).data.product
        const variant = created.variants.find((v) => v.title === "M / Negro")

        await api.post(
          `/admin/products/${created.id}/variants/batch`,
          { update: [{ id: variant.id, title: "M / Grafito" }] },
          adminHeaders
        )

        expect(
          itemOf(await getProduct(created.id), "M / Grafito").title
        ).toEqual("Remera básica · M / Grafito")
      })

      it("leaves an item the merchant renamed", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), {
            ...adminHeaders,
            params: inventoryFields,
          })
        ).data.product
        const { id } = itemOf(created, "Default variant")

        await api.post(
          `/admin/inventory-items/${id}`,
          { title: "Taza (depósito)" },
          adminHeaders
        )
        await api.post(
          `/admin/products/${created.id}`,
          { title: "Taza esmaltada" },
          adminHeaders
        )

        expect(
          itemOf(await getProduct(created.id), "Default variant").title
        ).toEqual("Taza (depósito)")
      })

      it("keeps the item's name when the update renames nothing", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}`,
          { description: "Hecha a mano" },
          adminHeaders
        )

        expect(
          itemOf(await getProduct(created.id), "Default variant").title
        ).toEqual("Taza de cerámica")
      })
    })

    describe("the default inventory item's SKU when the variant's changes", () => {
      const skuOf = async (id: string, title = "Default variant") =>
        itemOf(await getProduct(id), title).sku

      it("is the one the variant gets", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product

        expect(await skuOf(created.id)).toBeNull()

        await api.post(
          `/admin/products/${created.id}/variants/${created.variants[0].id}`,
          { sku: "TAZA-1" },
          adminHeaders
        )

        expect(await skuOf(created.id)).toEqual("TAZA-1")
      })

      it("is the one the variant gets through the product or in a batch", async () => {
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product
        const { id } = created.variants[0]

        await api.post(
          `/admin/products/${created.id}`,
          { variants: [{ id, sku: "TAZA-1" }] },
          adminHeaders
        )

        expect(await skuOf(created.id)).toEqual("TAZA-1")

        await api.post(
          `/admin/products/${created.id}/variants/batch`,
          { update: [{ id, sku: "TAZA-2" }] },
          adminHeaders
        )

        expect(await skuOf(created.id)).toEqual("TAZA-2")
      })

      const sized = async () =>
        (
          await api.post(
            "/admin/products",
            {
              title: "Remera",
              options: [{ title: "Talle", values: ["S", "M"] }],
              variants: ["S", "M"].map((size) => ({
                title: size,
                sku: `REM-${size}`,
                options: { Talle: size },
                prices: [],
              })),
            },
            adminHeaders
          )
        ).data.product
      const variantId = (product, title: string) =>
        product.variants.find((variant) => variant.title === title).id

      it("moves with the variants' when a save swaps them", async () => {
        const created = await sized()

        await api.post(
          `/admin/products/${created.id}/variants/batch`,
          {
            update: [
              { id: variantId(created, "S"), sku: "REM-X" },
              { id: variantId(created, "M"), sku: "REM-S" },
            ],
          },
          adminHeaders
        )

        expect(await skuOf(created.id, "S")).toEqual("REM-X")
        expect(await skuOf(created.id, "M")).toEqual("REM-S")
      })

      // What the dashboard's edit form sends: the options go with every save.
      it("is still the variant's after a save with its options fails at the prices", async () => {
        const created = await sized()
        const id = variantId(created, "S")

        const pricing = jest
          .spyOn(getContainer().resolve(Modules.PRICING), "updatePriceSets")
          .mockRejectedValueOnce(new Error("prices are down"))

        const error = await api
          .post(
            `/admin/products/${created.id}/variants/${id}`,
            {
              title: "Chico",
              sku: "REM-X",
              options: { Talle: "S" },
              prices: [{ currency_code: "usd", amount: 100 }],
            },
            adminHeaders
          )
          .catch((e) => e)

        expect(pricing).toHaveBeenCalled()
        pricing.mockRestore()
        expect(error.response.status).toEqual(500)

        const variant = (await getProduct(created.id)).variants.find(
          (variant) => variant.id === id
        )
        const item = variant.inventory_items[0].inventory

        expect([item.title, item.sku]).toEqual([
          `Remera · ${variant.title}`,
          variant.sku,
        ])
      })

      it("stays with an item the save takes off its variant, which can be counted again", async () => {
        const created = await sized()
        const id = variantId(created, "S")
        const path = `/admin/products/${created.id}/variants/${id}`

        await api.post(
          path,
          { sku: "REM-CH", manage_inventory: false },
          adminHeaders
        )
        await api.post(path, { manage_inventory: true }, adminHeaders)

        expect(await skuOf(created.id, "S")).toEqual("REM-CH")
      })

      it.each(["variant", "product"])(
        "stays when another variant shares the item, saving the %s",
        async (route) => {
          const created = (
            await api.post("/admin/products", oneVersionProduct(), adminHeaders)
          ).data.product
          const item = itemOf(await getProduct(created.id), "Default variant")
          const pack = (
            await api.post(
              "/admin/products",
              {
                title: "Pack x3",
                options: [{ title: "Pack", values: ["x3"] }],
                variants: [
                  {
                    title: "x3",
                    options: { Pack: "x3" },
                    prices: [],
                    manage_inventory: true,
                    inventory_items: [
                      { inventory_item_id: item.id, required_quantity: 3 },
                    ],
                  },
                ],
              },
              adminHeaders
            )
          ).data.product
          const { id } = pack.variants[0]

          expect(itemOf(await getProduct(pack.id), "x3").id).toEqual(item.id)

          if (route === "variant") {
            await api.post(
              `/admin/products/${pack.id}/variants/${id}`,
              { sku: "PACK-3" },
              adminHeaders
            )
          } else {
            await api.post(
              `/admin/products/${pack.id}`,
              { variants: [{ id, sku: "PACK-3" }] },
              adminHeaders
            )
          }

          const saved = await getProduct(pack.id)

          expect(saved.variants[0].sku).toEqual("PACK-3")
          expect(itemOf(saved, "x3").sku).toBeNull()
        }
      )

      it("saves the variant's and leaves the item's when another item has that SKU", async () => {
        await api.post(
          "/admin/inventory-items",
          { sku: "TAZA-1", title: "Suelto" },
          adminHeaders
        )
        const created = (
          await api.post("/admin/products", oneVersionProduct(), adminHeaders)
        ).data.product

        await api.post(
          `/admin/products/${created.id}/variants/${created.variants[0].id}`,
          { sku: "TAZA-1" },
          adminHeaders
        )

        const product = await getProduct(created.id)

        expect(product.variants[0].sku).toEqual("TAZA-1")
        expect(itemOf(product, "Default variant").sku).toBeNull()
      })
    })

    describe("adding variants", () => {
      // The step that reads the products' names, wherever the workflow nests it.
      const productsRead = (transaction) =>
        Object.entries(transaction.getFlow().steps).find(([key]) =>
          key.endsWith(".get-variant-products")
        )?.[1] as { invoke: { state: string } } | undefined

      const addVariant = async (variant: Record<string, unknown>) => {
        const product = (
          await api.post("/admin/products", remera(), adminHeaders)
        ).data.product

        const { transaction } = await createProductVariantsWorkflow(
          getContainer()
        ).run({
          input: {
            product_variants: [
              {
                product_id: product.id,
                title: "L / Blanco",
                options: { Talle: "L", Color: "Blanco" },
                prices: [{ currency_code: "usd", amount: 100 }],
                ...variant,
              },
            ],
          },
        })

        return transaction
      }

      it("does not read the products when no variant gets a default inventory item", async () => {
        const transaction = await addVariant({ manage_inventory: false })

        expect(productsRead(transaction)?.invoke.state ?? "skipped").toEqual(
          "skipped"
        )
      })

      it("reads the products when a variant gets a default inventory item", async () => {
        const transaction = await addVariant({ manage_inventory: true })

        expect(productsRead(transaction)?.invoke.state).toEqual("done")
      })
    })
  },
})
