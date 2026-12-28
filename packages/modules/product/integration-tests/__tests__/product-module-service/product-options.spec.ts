import { IProductModuleService } from "@medusajs/framework/types"
import {
  Modules,
  ProductStatus,
  toMikroORMEntity,
} from "@medusajs/framework/utils"
import { Product, ProductOption } from "@models"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { ProductProductOption } from "../../../src/models"

jest.setTimeout(30000)

moduleIntegrationTestRunner<IProductModuleService>({
  moduleName: Modules.PRODUCT,
  testSuite: ({ MikroOrmWrapper, service }) => {
    describe("ProductModuleService product options", () => {
      let optionOne: ProductOption
      let optionTwo: ProductOption
      let productOne: Product
      let productTwo: Product

      beforeEach(async () => {
        const testManager = await MikroOrmWrapper.forkManager()

        // Create products
        productOne = testManager.create(toMikroORMEntity(Product), {
          id: "product-1",
          title: "product 1",
          handle: "product-1",
          status: ProductStatus.PUBLISHED,
        })

        productTwo = testManager.create(toMikroORMEntity(Product), {
          id: "product-2",
          title: "product 2",
          handle: "product-2",
          status: ProductStatus.PUBLISHED,
        })

        // Create options (without linking products yet)
        optionOne = testManager.create(toMikroORMEntity(ProductOption), {
          id: "option-1",
          title: "option 1",
        })

        optionTwo = testManager.create(toMikroORMEntity(ProductOption), {
          id: "option-2",
          title: "option 2",
        })

        // Create pivot entities to link products ↔ options
        const productOptionOneLink = testManager.create(
          toMikroORMEntity(ProductProductOption),
          {
            id: "prodopt-1",
            product: productOne,
            product_option: optionOne,
          }
        )

        const productOptionTwoLink = testManager.create(
          toMikroORMEntity(ProductProductOption),
          {
            id: "prodopt-2",
            product: productTwo,
            product_option: optionTwo,
          }
        )

        // Persist everything
        await testManager.persistAndFlush([
          productOne,
          productTwo,
          optionOne,
          optionTwo,
          productOptionOneLink,
          productOptionTwoLink,
        ])
      })

      describe("listOptions", () => {
        it("should return options and count queried by ID", async () => {
          const options = await service.listProductOptions({
            id: optionOne.id,
          })

          expect(options).toEqual([
            expect.objectContaining({
              id: optionOne.id,
            }),
          ])
        })

        it("should return options and count based on the options and filter parameter", async () => {
          let options = await service.listProductOptions(
            {
              id: optionOne.id,
            },
            {
              take: 1,
            }
          )

          expect(options).toEqual([
            expect.objectContaining({
              id: optionOne.id,
            }),
          ])

          options = await service.listProductOptions({}, { take: 1, skip: 1 })

          expect(options).toEqual([
            expect.objectContaining({
              id: optionTwo.id,
            }),
          ])
        })

        it("should return only requested fields and relations for options", async () => {
          const options = await service.listProductOptions(
            {
              id: optionOne.id,
            },
            {
              select: ["title", "products.id"],
              relations: ["products"],
              take: 1,
            }
          )

          expect(options).toEqual([
            {
              id: optionOne.id,
              title: optionOne.title,
              products: [
                {
                  id: productOne.id,
                },
              ],
            },
          ])
        })
      })

      describe("listAndCountOptions", () => {
        it("should return options and count queried by ID", async () => {
          const [options, count] = await service.listAndCountProductOptions({
            id: optionOne.id,
          })

          expect(count).toEqual(1)
          expect(options).toEqual([
            expect.objectContaining({
              id: optionOne.id,
            }),
          ])
        })

        it("should return options and count based on the options and filter parameter", async () => {
          let [options, count] = await service.listAndCountProductOptions(
            {
              id: optionOne.id,
            },
            {
              take: 1,
            }
          )

          expect(count).toEqual(1)
          expect(options).toEqual([
            expect.objectContaining({
              id: optionOne.id,
            }),
          ])
          ;[options, count] = await service.listAndCountProductOptions(
            {},
            { take: 1 }
          )

          expect(count).toEqual(2)
          ;[options, count] = await service.listAndCountProductOptions(
            {},
            { take: 1, skip: 1 }
          )

          expect(count).toEqual(2)
          expect(options).toEqual([
            expect.objectContaining({
              id: optionTwo.id,
            }),
          ])
        })

        it("should return only requested fields and relations for options", async () => {
          const [options, count] = await service.listAndCountProductOptions(
            {
              id: optionOne.id,
            },
            {
              select: ["title", "products.id"],
              relations: ["products"],
              take: 1,
            }
          )

          expect(count).toEqual(1)
          expect(options).toEqual([
            {
              id: optionOne.id,
              title: optionOne.title,
              products: [
                {
                  id: productOne.id,
                },
              ],
            },
          ])
        })
      })

      describe("retrieveOption", () => {
        it("should return the requested option", async () => {
          const option = await service.retrieveProductOption(optionOne.id)

          expect(option).toEqual(
            expect.objectContaining({
              id: optionOne.id,
            })
          )
        })

        it("should return requested attributes when requested through config", async () => {
          const option = await service.retrieveProductOption(optionOne.id, {
            select: ["id", "products.handle", "products.title"],
            relations: ["products"],
          })

          expect(option).toEqual(
            expect.objectContaining({
              id: optionOne.id,
              products: [
                {
                  id: "product-1",
                  handle: "product-1",
                  title: "product 1",
                },
              ],
            })
          )
        })

        it("should throw an error when a option with ID does not exist", async () => {
          let error

          try {
            await service.retrieveProductOption("does-not-exist")
          } catch (e) {
            error = e
          }

          expect(error.message).toEqual(
            `ProductOption with id: does-not-exist was not found`
          )
        })
      })

      describe("deleteOptions", () => {
        const optionId = "option-1"

        it("should delete the product option given an ID successfully", async () => {
          await service.deleteProductOptions([optionId])

          const options = await service.listProductOptions({
            id: optionId,
          })

          expect(options).toHaveLength(0)
        })
      })

      describe("updateOptions", () => {
        const optionId = "option-1"

        it("should update the title of the option successfully", async () => {
          await service.upsertProductOptions([
            {
              id: optionId,
              title: "new test",
            },
          ])

          const productOption = await service.retrieveProductOption(optionId)

          expect(productOption.title).toEqual("new test")
        })

        it("should throw an error when an id does not exist", async () => {
          let error

          try {
            await service.updateProductOptions("does-not-exist", {})
          } catch (e) {
            error = e
          }

          expect(error.message).toEqual(
            `ProductOption with id: does-not-exist was not found`
          )
        })

        it("should throw when changing a global option to exclusive", async () => {
          let error

          try {
            await service.updateProductOptions(optionId, {
              is_exclusive: true,
            })
          } catch (e) {
            error = e
          }

          expect(error?.message).toEqual(
            `Cannot change product option: ${optionId} from global to exclusive.`
          )
        })

        it("should currently allow changing an exclusive option to global", async () => {
          const [exclusiveOption] = await service.createProductOptions([
            {
              title: "exclusive option",
              is_exclusive: true,
              values: ["v1"],
            },
          ])

          expect(exclusiveOption.is_exclusive).toBe(true)

          const updated = await service.updateProductOptions(
            exclusiveOption.id,
            { is_exclusive: false }
          )

          expect(updated.is_exclusive).toBe(false)

          const retrieved = await service.retrieveProductOption(
            exclusiveOption.id
          )
          expect(retrieved.is_exclusive).toBe(false)
        })
      })

      describe("createOptions", () => {
        it("should create a option successfully", async () => {
          const res = await service.createProductOptions([
            {
              title: "test",
              values: [],
            },
          ])

          const [productOption] = await service.listProductOptions(
            {
              title: "test",
            },
            {
              select: ["id", "title", "products.id"],
              relations: ["products"],
            }
          )

          expect(productOption).toEqual(
            expect.objectContaining({
              title: "test",
              products: [],
            })
          )
        })
      })

      // Pagly: the shop shows a product's options and values in this order.
      describe("the order of a product's options and values", () => {
        const sizes = ["Chica", "Mediana", "Grande", "Extra grande"]
        const names = ["Metal", "Talle", "Piedra", "Largo", "Grabado"]

        const orderOf = (product) =>
          product.options.map((option) => [
            option.title,
            option.values.map((value) => value.value),
          ])

        const read = async (id: string) => {
          const config = { relations: ["options", "options.values"] }
          const [listed] = await service.listProducts({ id }, config)
          const [[counted]] = await service.listAndCountProducts({ id }, config)
          const retrieved = await service.retrieveProduct(id, config)

          expect(orderOf(listed)).toEqual(orderOf(retrieved))
          expect(orderOf(counted)).toEqual(orderOf(retrieved))

          return retrieved
        }

        it("is the order they were given in", async () => {
          const given = names.map((title) => ({ title, values: sizes }))
          const created = await service.createProducts({
            title: "Anillo",
            options: given,
          })
          const expected = names.map((title) => [title, sizes])

          expect(orderOf(created)).toEqual(expected)

          const product = await read(created.id)

          expect(orderOf(product)).toEqual(expected)
          expect(
            product.options.map((option) => option.values.map((v) => v.rank))
          ).toEqual(names.map(() => [0, 1, 2, 3]))
        })

        it("is the ranks given with a new product's option", async () => {
          const created = await service.createProducts({
            title: "Remera",
            options: [
              {
                title: "Talle",
                values: ["L", "S", "M"],
                ranks: { S: 0, M: 1, L: 2 },
              },
            ],
          })

          expect(orderOf(await read(created.id))).toEqual([
            ["Talle", ["S", "M", "L"]],
          ])
        })

        it("follows the ranks when they change", async () => {
          const created = await service.createProducts({
            title: "Remera",
            options: [{ title: "Talle", values: ["L", "S", "M"] }],
          })

          await service.updateProductOptions(created.options[0].id, {
            ranks: { S: 0, M: 1, L: 2 },
          })

          expect(orderOf(await read(created.id))).toEqual([
            ["Talle", ["S", "M", "L"]],
          ])
        })

        it("puts a value added later after the ones there were", async () => {
          const created = await service.createProducts({
            title: "Remera",
            options: [{ title: "Talle", values: ["S", "M"] }],
          })

          await service.updateProductOptionValuesOnProduct({
            product_id: created.id,
            product_option_id: created.options[0].id,
            add: [{ value: "L" }, { value: "XL" }],
          })

          const product = await read(created.id)

          expect(orderOf(product)).toEqual([["Talle", ["S", "M", "L", "XL"]]])
          expect(product.options[0].values.map((v) => v.rank)).toEqual([
            0, 1, 2, 3,
          ])
        })

        // Options made before the values had a rank of their own.
        it("puts a value added later after ones with no rank", async () => {
          const created = await service.createProducts({
            title: "Remera",
            options: [{ title: "Talle", values: ["S", "M"] }],
          })
          const [option] = created.options

          await MikroOrmWrapper.forkManager().execute(
            `update product_option_value set rank = null where option_id = '${option.id}'`
          )
          await service.updateProductOptions(option.id, {
            values: ["S", "M", "L"],
            ranks: { L: 2 },
          })

          const { values } = await service.retrieveProductOption(option.id, {
            relations: ["values"],
          })

          expect(
            Object.fromEntries(values.map((row) => [row.value, row.rank]))
          ).toEqual({ S: 0, M: 1, L: 2 })
        })

        it("puts a value with no rank after the ones added with one", async () => {
          const option = await service.createProductOptions({
            title: "Talle",
            values: ["S", "M"],
          })

          await service.updateProductOptions(option.id, {
            values: ["S", "M", "XXL", "L", "XL"],
            ranks: { S: 0, M: 1, L: 2, XL: 3 },
          })

          const { values } = await service.retrieveProductOption(option.id, {
            relations: ["values"],
          })

          expect(
            Object.fromEntries(values.map((row) => [row.value, row.rank]))
          ).toEqual({ S: 0, M: 1, L: 2, XL: 3, XXL: 4 })
        })

        it("is the store's for an option shared between products", async () => {
          const option = await service.createProductOptions({
            title: "Color",
            values: ["Negro", "Blanco", "Azul"],
            ranks: { Azul: 0, Blanco: 1, Negro: 2 },
          })
          const idOf = (name: string) =>
            option.values.find((value) => value.value === name)!.id
          const created = await service.createProducts({
            title: "Remera",
            options: [
              { title: "Metal", values: ["Plata"] },
              { id: option.id, value_ids: [idOf("Negro"), idOf("Azul")] },
              { title: "Talle", values: ["S", "M"] },
            ],
          })

          expect(orderOf(await read(created.id))).toEqual([
            ["Metal", ["Plata"]],
            ["Color", ["Azul", "Negro"]],
            ["Talle", ["S", "M"]],
          ])
        })
      })
    })
  },
})
