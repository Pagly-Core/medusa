import {
  updatePriceSetsStep,
  updateProductVariantsWorkflow,
  upsertVariantPricesWorkflow,
} from "@medusajs/core-flows"
import { createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IPricingModuleService, IProductModuleService } from "@medusajs/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/utils"

jest.setTimeout(100000)

const laterStepFails = createStep("later-step-fails", async () => {
  throw new Error("a later step failed")
})

const updateThenFail = createWorkflow(
  "update-price-sets-then-fail",
  (input: any) => {
    updatePriceSetsStep(input)
    laterStepFails()
  }
)

const updateOnly = createWorkflow("update-price-sets-only", (input: any) => {
  updatePriceSetsStep(input)
})

const updateVariantsThenFail = createWorkflow(
  "update-variants-then-fail",
  (input: any) => {
    updateProductVariantsWorkflow.runAsStep({ input })
    laterStepFails()
  }
)

const upsertVariantPricesThenFail = createWorkflow(
  "upsert-variant-prices-then-fail",
  (input: any) => {
    upsertVariantPricesWorkflow.runAsStep({ input })
    laterStepFails()
  }
)

/**
 * When a later step fails, the prices a save changed go back to exactly what
 * was stored: the undo gives the pricing module every price of the set, since
 * the module deletes the ones it isn't given.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ getContainer }) => {
    describe("updatePriceSetsStep: a later step fails", () => {
      let container
      let pricing: IPricingModuleService

      beforeAll(() => {
        container = getContainer()
        pricing = container.resolve(Modules.PRICING)
      })

      // Everything stored about the prices of a set, sale prices included
      const storedPrices = async (...priceSetIds: string[]) => {
        const prices: any[] = await pricing.listPrices(
          { price_set_id: priceSetIds },
          { relations: ["price_rules"], take: null as any }
        )

        return prices
          .map((price) => ({
            id: price.id,
            price_set_id: price.price_set_id,
            price_list_id: price.price_list_id,
            title: price.title,
            currency_code: price.currency_code,
            amount: price.amount,
            min_quantity: price.min_quantity,
            max_quantity: price.max_quantity,
            rules_count: price.rules_count,
            rules: price.price_rules
              .map((rule) => `${rule.attribute} ${rule.operator} ${rule.value}`)
              .sort(),
          }))
          .sort((a, b) => a.id.localeCompare(b.id))
      }

      const createSet = async (prices: any[] = []) =>
        (await pricing.createPriceSets({ prices })).id

      const saveAndFail = async (input: any) => {
        const { errors } = await updateThenFail(container).run({
          input,
          throwOnError: false,
        })

        // Only the later step: the save itself worked, and so did its undo
        expect(errors.map((e) => [e.handlerType, e.error.message])).toEqual([
          ["invoke", "a later step failed"],
        ])
      }

      const amountFor = async (priceSetId: string, context: any) => {
        const [price] = await pricing.calculatePrices(
          { id: [priceSetId] },
          { context }
        )
        return price?.calculated_amount
      }

      it("a region price keeps its region", async () => {
        const id = await createSet([
          { currency_code: "uyu", amount: 500 },
          { currency_code: "uyu", amount: 450, rules: { region_id: "reg_uy" } },
        ])
        const before = await storedPrices(id)
        const idOf = (amount) => before.find((p) => p.amount === amount)!.id

        await saveAndFail({
          price_sets: [
            {
              id,
              prices: [
                { id: idOf(500), currency_code: "uyu", amount: 501 },
                {
                  id: idOf(450),
                  currency_code: "uyu",
                  amount: 451,
                  rules: { region_id: "reg_uy" },
                },
              ],
            },
          ],
        })

        expect(await storedPrices(id)).toEqual(before)
        expect(before).toHaveLength(2)
        expect(before.find((p) => p.amount === 450)).toEqual(
          expect.objectContaining({
            rules: ["region_id eq reg_uy"],
            rules_count: 1,
          })
        )

        // Without its region the 450 would be the price for everybody
        expect(await amountFor(id, { currency_code: "uyu" })).toEqual(500)
        expect(
          await amountFor(id, { currency_code: "uyu", region_id: "reg_uy" })
        ).toEqual(450)
      })

      it("a price with conditions keeps them, two on the same attribute included", async () => {
        const id = await createSet([
          { currency_code: "uyu", amount: 250 },
          {
            currency_code: "uyu",
            amount: 150.5,
            rules: {
              region_id: "reg_uy",
              item_total: [
                { operator: "gte", value: 2000 },
                { operator: "lte", value: 4000.5 },
              ],
            },
          },
          {
            currency_code: "uyu",
            amount: 0,
            rules: { item_total: [{ operator: "gt", value: 4000.5 }] },
          },
          {
            currency_code: "uyu",
            amount: 90,
            rules: {
              item_total: [
                { operator: "eq", value: 100 },
                { operator: "lt", value: 200 },
              ],
            },
          },
        ])
        const before = await storedPrices(id)
        const idOf = (amount) => before.find((p) => p.amount === amount)!.id

        await saveAndFail({
          price_sets: [
            {
              id,
              prices: [
                { id: idOf(250), currency_code: "uyu", amount: 260 },
                {
                  id: idOf(150.5),
                  currency_code: "uyu",
                  amount: 160,
                  rules: {
                    item_total: [
                      { operator: "gte", value: 3000 },
                      { operator: "lte", value: 5000 },
                    ],
                  },
                },
                // Only the amount: its condition was not part of the save
                { id: idOf(0), currency_code: "uyu", amount: 10 },
              ],
            },
          ],
        })

        expect(await storedPrices(id)).toEqual(before)
        expect(before.find((p) => p.amount === 150.5)).toEqual(
          expect.objectContaining({
            rules: [
              "item_total gte 2000",
              "item_total lte 4000.5",
              "region_id eq reg_uy",
            ],
            rules_count: 3,
          })
        )
      })

      it("a price the save gave a region has none again", async () => {
        const id = await createSet([{ currency_code: "uyu", amount: 500 }])
        const before = await storedPrices(id)

        await saveAndFail({
          price_sets: [
            {
              id,
              prices: [
                {
                  id: before[0].id,
                  currency_code: "uyu",
                  amount: 500,
                  rules: { region_id: "reg_uy" },
                },
              ],
            },
          ],
        })

        expect(await storedPrices(id)).toEqual(before)
        expect(before).toEqual([
          expect.objectContaining({ rules: [], rules_count: 0 }),
        ])
      })

      it("a sale price stays in its list, once", async () => {
        const id = await createSet([
          { currency_code: "uyu", amount: 500 },
          { currency_code: "uyu", amount: 450, rules: { region_id: "reg_uy" } },
        ])
        const [list] = await pricing.createPriceLists([
          {
            title: "Sale",
            description: "Sale",
            status: "active" as any,
            prices: [
              { currency_code: "uyu", amount: 300, price_set_id: id },
              {
                currency_code: "uyu",
                amount: 290,
                price_set_id: id,
                rules: { region_id: "reg_uy" },
              },
            ],
          },
        ])
        const before = await storedPrices(id)

        await saveAndFail({
          price_sets: [{ id, prices: [{ currency_code: "uyu", amount: 501 }] }],
        })

        expect(await storedPrices(id)).toEqual(before)
        expect(
          before
            .filter((p) => p.price_list_id === list.id)
            .map((p) => p.amount)
            .sort()
        ).toEqual([290, 300])
      })

      it("a price the save dropped is back and one it added is gone, each value as it was", async () => {
        const id = await createSet([
          {
            title: "Retail",
            currency_code: "uyu",
            amount: 500.25,
            min_quantity: 1,
            max_quantity: 9,
          },
          { currency_code: "uyu", amount: 400, min_quantity: 10 },
          { currency_code: "usd", amount: 12.99 },
        ])
        const before = await storedPrices(id)
        const idOf = (amount) => before.find((p) => p.amount === amount)!.id

        await saveAndFail({
          price_sets: [
            {
              id,
              prices: [
                // The 400 is dropped
                {
                  id: idOf(500.25),
                  title: "Wholesale",
                  currency_code: "ars",
                  amount: 1,
                  min_quantity: 2,
                  max_quantity: 3,
                },
                // No quantities nor title before the save
                {
                  id: idOf(12.99),
                  title: "Dollars",
                  currency_code: "usd",
                  amount: 13,
                  min_quantity: 5,
                  max_quantity: 6,
                },
                { currency_code: "eur", amount: 11 },
              ],
            },
          ],
        })

        expect(await storedPrices(id)).toEqual(before)
        expect(before.find((p) => p.amount === 500.25)).toEqual(
          expect.objectContaining({
            title: "Retail",
            min_quantity: 1,
            max_quantity: 9,
          })
        )
      })

      it("every set of the save goes back, whether it had prices or not", async () => {
        const first = await createSet([
          { currency_code: "uyu", amount: 500 },
          { currency_code: "uyu", amount: 450, rules: { region_id: "reg_uy" } },
        ])
        const second = await createSet([{ currency_code: "uyu", amount: 700 }])
        const empty = await createSet()
        const other = await createSet([{ currency_code: "uyu", amount: 900 }])
        const before = await storedPrices(first, second, empty, other)

        await saveAndFail({
          price_sets: [first, second, empty].map((id, i) => ({
            id,
            prices: [{ currency_code: "uyu", amount: i + 1 }],
          })),
        })

        expect(await storedPrices(first, second, empty, other)).toEqual(before)
        expect(await storedPrices(empty)).toEqual([])
      })

      it("a set with many prices gets them all back", async () => {
        const id = await createSet(
          Array.from({ length: 120 }, (_, i) => ({
            currency_code: "uyu",
            amount: 1000 - i,
            min_quantity: i * 10 + 1,
            max_quantity: i * 10 + 10,
          }))
        )
        const before = await storedPrices(id)

        await saveAndFail({
          price_sets: [{ id, prices: [{ currency_code: "uyu", amount: 1 }] }],
        })

        expect(before).toHaveLength(120)
        expect(await storedPrices(id)).toEqual(before)
      })

      describe("with a selector and an update", () => {
        it("prices go back whole, not only the fields the update had", async () => {
          const prices = [
            {
              title: "Retail",
              currency_code: "uyu",
              amount: 500,
              min_quantity: 1,
              max_quantity: 9,
            },
            {
              currency_code: "uyu",
              amount: 450,
              rules: {
                region_id: "reg_uy",
                item_total: [
                  { operator: "gte", value: 2000 },
                  { operator: "lte", value: 4000 },
                ],
              },
            },
          ]
          const first = await createSet(prices)
          const second = await createSet(prices)
          const empty = await createSet()
          await pricing.createPriceLists([
            {
              title: "Sale",
              description: "Sale",
              status: "active" as any,
              prices: [
                { currency_code: "uyu", amount: 300, price_set_id: first },
              ],
            },
          ])
          const before = await storedPrices(first, second, empty)
          expect(before).toHaveLength(5)

          await saveAndFail({
            selector: { id: [first, second, empty] },
            update: { prices: [{ currency_code: "uyu", amount: 1 }] },
          })

          expect(await storedPrices(first, second, empty)).toEqual(before)
        })

        it("an update with rules is undone too", async () => {
          const id = await createSet([
            { currency_code: "uyu", amount: 500 },
            {
              currency_code: "uyu",
              amount: 450,
              rules: { region_id: "reg_uy" },
            },
          ])
          const before = await storedPrices(id)

          await saveAndFail({
            selector: { id: [id] },
            update: {
              prices: [
                {
                  currency_code: "uyu",
                  amount: 1,
                  rules: { region_id: "reg_ar" },
                },
              ],
            },
          })

          expect(await storedPrices(id)).toEqual(before)
        })
      })

      describe("in the workflows that save a variant's prices", () => {
        let product
        let priceSetId: string

        beforeEach(async () => {
          const products: IProductModuleService = container.resolve(
            Modules.PRODUCT
          )
          product = await products.createProducts({
            title: "Shirt",
            options: [{ title: "Size", values: ["S"] }],
            variants: [{ title: "S", options: { Size: "S" } }],
          })
          priceSetId = await createSet([
            { currency_code: "uyu", amount: 500 },
            {
              currency_code: "uyu",
              amount: 450,
              rules: { region_id: "reg_uy" },
            },
          ])
          await container.resolve(ContainerRegistrationKeys.LINK).create({
            [Modules.PRODUCT]: { variant_id: product.variants[0].id },
            [Modules.PRICING]: { price_set_id: priceSetId },
          })
        })

        const prices = [{ currency_code: "uyu", amount: 1 }]

        it.each([
          [
            "updateProductVariantsWorkflow, variants by id",
            updateVariantsThenFail,
            () => ({
              product_variants: [{ id: product.variants[0].id, prices }],
            }),
          ],
          [
            "updateProductVariantsWorkflow, selector and update",
            updateVariantsThenFail,
            () => ({
              selector: { id: [product.variants[0].id] },
              update: { prices },
            }),
          ],
          [
            "upsertVariantPricesWorkflow",
            upsertVariantPricesThenFail,
            () => ({
              variantPrices: [
                {
                  variant_id: product.variants[0].id,
                  product_id: product.id,
                  prices,
                },
              ],
              previousVariantIds: [product.variants[0].id],
            }),
          ],
        ])("%s", async (_, workflow: any, input) => {
          const before = await storedPrices(priceSetId)

          const { errors } = await workflow(container).run({
            input: input(),
            throwOnError: false,
          })

          expect(errors.map((e) => e.error.message)).toEqual([
            "a later step failed",
          ])
          expect(before).toHaveLength(2)
          expect(await storedPrices(priceSetId)).toEqual(before)
        })
      })

      it("a save that works leaves what it saved", async () => {
        const id = await createSet([
          { currency_code: "uyu", amount: 500 },
          { currency_code: "uyu", amount: 450, rules: { region_id: "reg_uy" } },
          { currency_code: "usd", amount: 12 },
        ])
        const before = await storedPrices(id)
        const idOf = (amount) => before.find((p) => p.amount === amount)!.id

        await updateOnly(container).run({
          input: {
            price_sets: [
              {
                id,
                prices: [
                  { id: idOf(500), currency_code: "uyu", amount: 501 },
                  { id: idOf(450), amount: 451 },
                  { currency_code: "eur", amount: 11 },
                ],
              },
            ],
          },
        })

        const after = await storedPrices(id)
        expect(after).toHaveLength(3)
        expect(after).toEqual(
          expect.arrayContaining([
            { ...before.find((p) => p.amount === 500)!, amount: 501 },
            { ...before.find((p) => p.amount === 450)!, amount: 451 },
            expect.objectContaining({
              currency_code: "eur",
              amount: 11,
              rules: [],
            }),
          ])
        )
      })
    })
  },
})
