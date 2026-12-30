import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules, ProductStatus } from "@medusajs/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"

jest.setTimeout(120000)

/**
 * A merchant on a phone types "lampara", "Nunez" or "géoda". Every admin list
 * goes through the same free text filter, so one of each kind is enough: a
 * column of its own, a column of a relation, and a number.
 */
medusaIntegrationTestRunner({
  testSuite: ({ dbConnection, getContainer, api }) => {
    beforeEach(async () => {
      await createAdminUser(dbConnection, adminHeaders, getContainer())
    })

    /** What a list answers for a search, by the field that names a row. */
    const search = async (path: string, key: string, field: string, q: string) =>
      (
        await api.get(
          `${path}?${new URLSearchParams({
            q,
            fields: `id,${field}`,
          }).toString()}`,
          adminHeaders
        )
      ).data[key]
        .map((row: any) => row[field])
        .sort()

    const post = (path: string, body: object) =>
      api.post(path, body, adminHeaders)

    describe("lists searched without the right accents", () => {
      it("finds products", async () => {
        for (const [title, description, value] of [
          ["Lámpara de pie", "Con pantalla de lino", "Única"],
          ["Geoda chica", "Piedra 100% natural", "Chica"],
          ["Moño dorado", "Para regalo", "Talle_1"],
        ]) {
          await post("/admin/products", {
            title,
            description,
            status: ProductStatus.PUBLISHED,
            options: [{ title: "Tamaño", values: [value] }],
            variants: [
              { title: value, prices: [], options: { Tamaño: value } },
            ],
          })
        }

        const products = (q: string) =>
          search("/admin/products", "products", "title", q)

        const lamp = ["Lámpara de pie"]
        for (const typed of ["lampara", "lámpara", "LÁMPARA", "Lampara", "làmpara"]) {
          expect([typed, await products(typed)]).toEqual([typed, lamp])
        }
        expect(await products("géoda")).toEqual(["Geoda chica"])
        // The ñ is typed as an n on many keyboards.
        expect(await products("mono")).toEqual(["Moño dorado"])
        expect(await products("MOÑO")).toEqual(["Moño dorado"])
        // Every word still counts, each where it is: title and description.
        expect(await products("LINO lampara")).toEqual(lamp)
        expect(await products("lampara dorado")).toEqual([])
        // A variant's title is a relation's column.
        expect(await products("unica")).toEqual(lamp)
        expect(await products("no-hay")).toEqual([])
      })

      it("takes signs as they are typed", async () => {
        for (const title of ["Piedra 100% natural", "Piedra 1000 natural", "Pack (x3) [oferta]"]) {
          await post("/admin/products", {
            title,
            options: [{ title: "Talle", values: ["Único"] }],
          })
        }

        const products = (q: string) =>
          search("/admin/products", "products", "title", q)

        expect(await products("100%")).toEqual(["Piedra 100% natural"])
        expect(await products("(x3)")).toEqual(["Pack (x3) [oferta]"])
        expect(await products("[oferta]")).toEqual(["Pack (x3) [oferta]"])
        for (const typed of ["(", "[", "*", "+", "?", "\\", "{2}", "^", "$", ".*", "|"]) {
          await expect(products(typed)).resolves.toEqual(
            typed === "(" || typed === "[" ? ["Pack (x3) [oferta]"] : []
          )
        }
        // Far longer than any word, and more words than any search.
        expect(await products("á".repeat(1000))).toEqual([])
        expect(await products("piedra ".repeat(60))).toEqual([
          "Piedra 100% natural",
          "Piedra 1000 natural",
        ])
        expect(
          await products("piedra " + Array.from({ length: 60 }, (_, i) => `p${i}`).join(" "))
        ).toEqual([])
      })

      it("finds customers", async () => {
        await post("/admin/customers", {
          email: "lucia@example.com",
          first_name: "Lucía",
          last_name: "Núñez",
        })
        await post("/admin/customers", {
          email: "rocio@example.com",
          first_name: "Rocio",
          last_name: "Perez",
        })

        const customers = (q: string) =>
          search("/admin/customers", "customers", "email", q)

        for (const typed of ["Nunez", "Núñez", "nuñez", "NUNEZ", "lucia nunez"]) {
          expect([typed, await customers(typed)]).toEqual([typed, ["lucia@example.com"]])
        }
        for (const typed of ["Rocío", "rocio", "Pérez", "rocío pérez"]) {
          expect([typed, await customers(typed)]).toEqual([typed, ["rocio@example.com"]])
        }
      })

      it("finds orders by the customer's name, and by their number", async () => {
        const [order] = await getContainer()
          .resolve(Modules.ORDER)
          .createOrders([
            {
              email: "lucia@example.com",
              currency_code: "uyu",
              shipping_address: {
                first_name: "Lucía",
                last_name: "Núñez",
                city: "Paysandú",
              },
            },
            {
              email: "otro@example.com",
              currency_code: "uyu",
              shipping_address: { first_name: "Martin", last_name: "Silva" },
            },
          ] as any)

        const orders = (q: string) =>
          search("/admin/orders", "orders", "email", q)

        for (const typed of ["Nunez", "Lucía Nuñez", "lucia nunez", "paysandu"]) {
          expect([typed, await orders(typed)]).toEqual([typed, ["lucia@example.com"]])
        }
        expect(await orders("Martín")).toEqual(["otro@example.com"])
        // A number is a cast column.
        expect(await orders(String(order.display_id))).toEqual(["lucia@example.com"])
      })

      it("finds collections, categories and discounts", async () => {
        await post("/admin/collections", { title: "Edición otoño", handle: "ed-1" })
        await post("/admin/collections", { title: "Jardin", handle: "ed-2" })
        await post("/admin/product-categories", { name: "Iluminación", handle: "cat-1" })
        await post("/admin/product-categories", { name: "Decoracion", handle: "cat-2" })
        for (const code of ["CAMPAÑA10", "NAVIDAD"]) {
          await post("/admin/promotions", {
            code,
            type: "standard",
            application_method: {
              type: "percentage",
              target_type: "order",
              value: 10,
            },
          })
        }

        const collections = (q: string) =>
          search("/admin/collections", "collections", "title", q)
        expect(await collections("edicion otono")).toEqual(["Edición otoño"])
        expect(await collections("Jardín")).toEqual(["Jardin"])

        const categories = (q: string) =>
          search("/admin/product-categories", "product_categories", "name", q)
        expect(await categories("iluminacion")).toEqual(["Iluminación"])
        expect(await categories("decoración")).toEqual(["Decoracion"])

        const discounts = (q: string) =>
          search("/admin/promotions", "promotions", "code", q)
        expect(await discounts("campana")).toEqual(["CAMPAÑA10"])
        expect(await discounts("návidad")).toEqual(["NAVIDAD"])
      })

      it("finds them from the admin's search box too", async () => {
        await post("/admin/collections", { title: "Edición otoño", handle: "ed-1" })

        const { data } = await api.get(
          "/admin/search?q=edicion&entity=product_collection",
          adminHeaders
        )

        expect(data.results[0].data).toEqual([
          expect.objectContaining({ title: "Edición otoño" }),
        ])
      })
    })
  },
})
