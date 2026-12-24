import {
  batchPriceListPricesWorkflow,
  createPriceListPricesStep,
  createPriceListPricesWorkflow,
  removePriceListPricesStep,
  updatePriceListPricesStep,
  updatePriceListPricesWorkflow,
} from "@medusajs/core-flows"
import {
  createStep,
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IPricingModuleService, IProductModuleService } from "@medusajs/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/utils"

jest.setTimeout(100000)

const laterStepFails = createStep("prices-later-step-fails", async () => {
  throw new Error("a later step failed")
})

const removeListsAndPrices = createStep(
  "remove-lists-and-prices",
  async (ids: { lists: string[]; prices: string[] }, { container }) => {
    const pricing = container.resolve(Modules.PRICING)
    await pricing.softDeletePriceLists(ids.lists)
    await pricing.removePrices(ids.prices)
  }
)

// Someone else's save, which this one knows nothing about
const changePricesElsewhere = createStep(
  "change-prices-elsewhere",
  async (data: any, { container }) => {
    await container.resolve(Modules.PRICING).updatePriceListPrices(data)
  }
)

const thenFail = (id: string, save: (input: any) => void) =>
  createWorkflow(id, (input: any) => {
    save(input)
    laterStepFails()
  })

const addThenFail = thenFail("add-list-prices-then-fail", (input) =>
  createPriceListPricesWorkflow.runAsStep({ input })
)
const updateThenFail = thenFail("update-list-prices-then-fail", (input) =>
  updatePriceListPricesWorkflow.runAsStep({ input })
)
const batchThenFail = thenFail("batch-list-prices-then-fail", (input) =>
  batchPriceListPricesWorkflow.runAsStep({ input })
)
const saveThenRemoveThenFail = thenFail(
  "save-list-prices-remove-then-fail",
  (input) => {
    updatePriceListPricesStep(input.update)
    createPriceListPricesStep(input.create)
    removeListsAndPrices(input.remove)
  }
)
const removeThenUpdateThenFail = thenFail(
  "remove-list-prices-update-then-fail",
  (input) => {
    removePriceListPricesStep(input.remove)
    updatePriceListPricesStep(input.update)
  }
)
const saveThenChangeElsewhereThenFail = thenFail(
  "save-list-prices-change-elsewhere-then-fail",
  (input) => {
    updatePriceListPricesStep(input.update)
    createPriceListPricesStep(input.create)
    changePricesElsewhere(input.elsewhere)
  }
)
const addStepOnly = createWorkflow("add-list-prices-only", (input: any) => {
  return new WorkflowResponse(createPriceListPricesStep(input))
})
const updateStepOnly = createWorkflow(
  "update-list-prices-only",
  (input: any) => {
    return new WorkflowResponse(updatePriceListPricesStep(input))
  }
)

/**
 * When a later step fails, the prices of a price list go back to what was
 * stored: the ones the save changed are as they were, whichever way the
 * pricing module got to them, and the ones it added are gone.
 */
medusaIntegrationTestRunner({
  env: {},
  testSuite: ({ getContainer }) => {
    describe("Price list prices: a later step fails", () => {
      let container
      let pricing: IPricingModuleService
      let small
      let large
      let setOf: Record<string, string>
      let sale
      let outlet

      beforeEach(async () => {
        container = getContainer()
        pricing = container.resolve(Modules.PRICING)
        const products: IProductModuleService = container.resolve(
          Modules.PRODUCT
        )

        const product = await products.createProducts({
          title: "Shirt",
          options: [{ title: "Size", values: ["S", "L"] }],
          variants: ["S", "L"].map((size) => ({
            title: size,
            options: { Size: size },
          })),
        })
        small = product.variants.find((v) => v.title === "S")!.id
        large = product.variants.find((v) => v.title === "L")!.id

        const [smallSet, largeSet] = await pricing.createPriceSets([
          {
            prices: [
              { currency_code: "uyu", amount: 500 },
              {
                currency_code: "uyu",
                amount: 480,
                rules: { region_id: "reg_uy" },
              },
            ],
          },
          { prices: [{ currency_code: "uyu", amount: 700 }] },
        ])
        setOf = { [small]: smallSet.id, [large]: largeSet.id }
        await container.resolve(ContainerRegistrationKeys.LINK).create(
          Object.entries(setOf).map(([variant_id, price_set_id]) => ({
            [Modules.PRODUCT]: { variant_id },
            [Modules.PRICING]: { price_set_id },
          }))
        )
        ;[sale, outlet] = (
          await pricing.createPriceLists([
            {
              title: "Sale",
              description: "Sale",
              status: "active" as any,
              prices: [
                {
                  title: "Winter",
                  currency_code: "uyu",
                  amount: 300.5,
                  min_quantity: 1,
                  max_quantity: 9,
                  price_set_id: smallSet.id,
                } as any,
                {
                  currency_code: "uyu",
                  amount: 290,
                  price_set_id: smallSet.id,
                  rules: { region_id: "reg_uy" },
                },
                {
                  currency_code: "uyu",
                  amount: 280,
                  price_set_id: smallSet.id,
                  rules: {
                    region_id: "reg_uy",
                    item_total: [
                      { operator: "gte", value: 2000 },
                      { operator: "lte", value: 4000.5 },
                    ],
                  } as any,
                },
                {
                  currency_code: "usd",
                  amount: 8,
                  price_set_id: smallSet.id,
                },
                {
                  currency_code: "uyu",
                  amount: 600,
                  price_set_id: largeSet.id,
                },
              ],
            },
            {
              title: "Outlet",
              description: "Outlet",
              status: "active" as any,
              prices: [
                {
                  currency_code: "uyu",
                  amount: 250,
                  price_set_id: smallSet.id,
                },
                {
                  currency_code: "uyu",
                  amount: 550,
                  price_set_id: largeSet.id,
                },
              ],
            },
          ])
        ).sort((a, b) => b.title.localeCompare(a.title))
      })

      // Everything stored, the variants' ordinary prices included
      const storedPrices = async () => {
        const prices: any[] = await pricing.listPrices(
          { price_set_id: Object.values(setOf) },
          { relations: ["price_rules"] }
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

      const priceOf = (prices, amount: number) =>
        prices.find((price) => price.amount === amount)!

      const isUndone = async (workflow: any, input: any, stored = 10) => {
        const before = await storedPrices()
        expect(before).toHaveLength(stored)

        const { errors } = await workflow(container).run({
          input,
          throwOnError: false,
        })

        expect(errors.map((e) => [e.handlerType, e.error.message])).toEqual([
          ["invoke", "a later step failed"],
        ])
        expect(await storedPrices()).toEqual(before)
      }

      describe("updating prices", () => {
        it("every one goes back whole, with its conditions", async () => {
          const before = await storedPrices()

          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  {
                    id: priceOf(before, 300.5).id,
                    variant_id: small,
                    title: "Summer",
                    currency_code: "ars",
                    amount: 1,
                    min_quantity: 2,
                    max_quantity: 3,
                  },
                  // Only the amount
                  {
                    id: priceOf(before, 290).id,
                    variant_id: small,
                    amount: 2,
                  },
                  // Other conditions
                  {
                    id: priceOf(before, 280).id,
                    variant_id: small,
                    amount: 3,
                    rules: { item_total: [{ operator: "gte", value: 1 }] },
                  },
                  // Conditions and quantities that weren't there
                  {
                    id: priceOf(before, 600).id,
                    variant_id: large,
                    amount: 4,
                    min_quantity: 5,
                    max_quantity: 6,
                    rules: { region_id: "reg_ar" },
                  },
                ],
              },
            ],
          })

          expect(priceOf(before, 300.5)).toEqual(
            expect.objectContaining({
              title: "Winter",
              min_quantity: 1,
              max_quantity: 9,
            })
          )
          expect(priceOf(before, 280)).toEqual(
            expect.objectContaining({
              rules_count: 3,
              rules: [
                "item_total gte 2000",
                "item_total lte 4000.5",
                "region_id eq reg_uy",
              ],
            })
          )
        })

        it("one sent without an id is gone, and the one it matched goes back", async () => {
          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  { variant_id: large, currency_code: "eur", amount: 5 },
                  // The stored 290
                  {
                    variant_id: small,
                    currency_code: "uyu",
                    amount: 6,
                    min_quantity: null,
                    max_quantity: null,
                    rules: { region_id: "reg_uy" },
                  },
                ],
              },
            ],
          })
        })

        it("one that turns into another stored price: both go back", async () => {
          const before = await storedPrices()
          // The dollars become pesos of the region: what the 290 is
          const dollars = {
            id: priceOf(before, 8).id,
            variant_id: small,
            currency_code: "uyu",
            amount: 7,
            min_quantity: null,
            max_quantity: null,
            rules: { region_id: "reg_uy" },
          }

          await isUndone(updateThenFail, {
            data: [{ id: sale.id, prices: [dollars] }],
          })
          // With a price without an id, the module reads the 290 and updates it
          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  dollars,
                  { variant_id: small, currency_code: "uyu", amount: 5 },
                ],
              },
            ],
          })
        })

        it("two that end up alike, or swapped, go back each to its own", async () => {
          const before = await storedPrices()
          const dollars = {
            id: priceOf(before, 8).id,
            variant_id: small,
            currency_code: "uyu",
            amount: 7,
            rules: { region_id: "reg_uy" },
          }

          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  dollars,
                  { id: priceOf(before, 290).id, variant_id: small, amount: 6 },
                ],
              },
            ],
          })
          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  dollars,
                  {
                    id: priceOf(before, 290).id,
                    variant_id: small,
                    currency_code: "usd",
                    amount: 6,
                    rules: {},
                  },
                ],
              },
            ],
          })
        })

        it("one sent with another variant or another list goes back to its own", async () => {
          const before = await storedPrices()

          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  // S's, sent as L's, beside L's own
                  { id: priceOf(before, 8).id, variant_id: large, amount: 1 },
                  {
                    id: priceOf(before, 600).id,
                    variant_id: large,
                    currency_code: "usd",
                    amount: 2,
                  },
                  // The outlet's
                  { id: priceOf(before, 250).id, variant_id: small, amount: 3 },
                ],
              },
            ],
          })
        })

        it("two that trade variants go back each to its own", async () => {
          const before = await storedPrices()

          // S's dollars become L's pesos, and L's pesos S's dollars
          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  {
                    id: priceOf(before, 8).id,
                    variant_id: large,
                    currency_code: "uyu",
                    amount: 1,
                  },
                  {
                    id: priceOf(before, 600).id,
                    variant_id: small,
                    currency_code: "usd",
                    amount: 2,
                  },
                ],
              },
            ],
          })
        })

        it("several lists with the same variant, each goes back", async () => {
          const before = await storedPrices()

          await isUndone(updateThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  {
                    id: priceOf(before, 300.5).id,
                    variant_id: small,
                    amount: 1,
                  },
                  { id: priceOf(before, 600).id, variant_id: large, amount: 2 },
                ],
              },
              {
                id: outlet.id,
                prices: [
                  { id: priceOf(before, 250).id, variant_id: small, amount: 3 },
                  { variant_id: small, currency_code: "usd", amount: 4 },
                ],
              },
            ],
          })
        })

        it("many lists with many prices, every one goes back", async () => {
          const lists = await pricing.createPriceLists(
            Array.from({ length: 20 }, (_, list) => ({
              title: `List ${list}`,
              description: `List ${list}`,
              prices: [1, 2, 3].map((quantity) => ({
                currency_code: "uyu",
                amount: 1000 + list * 10 + quantity,
                min_quantity: quantity,
                max_quantity: quantity,
                price_set_id: setOf[small],
              })),
            }))
          )
          const before = await storedPrices()

          const save = jest.spyOn(pricing, "updatePriceListPrices")

          await isUndone(
            updateThenFail,
            {
              data: lists.map(({ id }) => ({
                id,
                prices: before
                  .filter((price) => price.price_list_id === id)
                  .map((price) => ({
                    id: price.id,
                    variant_id: small,
                    currency_code: "uyu",
                    amount: 1,
                    min_quantity: price.min_quantity,
                    max_quantity: price.max_quantity,
                  })),
              })),
            },
            70
          )

          const saved = await save.mock.results[0].value
          save.mockRestore()

          expect(new Set(saved.map((price) => price.id)).size).toEqual(60)
          expect(saved.every((price) => price.amount === 1)).toEqual(true)
        })

        it("a removed price is read, and goes back, only when it is sent", async () => {
          const before = await storedPrices()
          const [sent, removed] = [8, 300.5].map((n) => priceOf(before, n).id)
          await pricing.softDeletePrices([sent, removed])
          const read = jest.spyOn(pricing, "listPrices")

          await isUndone(
            updateThenFail,
            {
              data: [
                {
                  id: sale.id,
                  prices: [
                    { id: sent, variant_id: small, amount: 1 },
                    { variant_id: small, currency_code: "eur", amount: 2 },
                  ],
                },
              ],
            },
            8
          )

          const readIds = (
            await Promise.all(read.mock.results.map((result) => result.value))
          )
            .flat()
            .map((price) => price.id)
          read.mockRestore()

          expect(readIds).toContain(sent)
          expect(readIds).not.toContain(removed)

          const [price] = await pricing.listPrices(
            { id: [sent] },
            { withDeleted: true }
          )
          expect(price.amount).toEqual(8)
        })

        it("an ordinary price is refused, and nothing changes", async () => {
          const before = await storedPrices()

          const { errors } = await updatePriceListPricesWorkflow(container).run(
            {
              input: {
                data: [
                  {
                    id: sale.id,
                    prices: [
                      {
                        id: priceOf(before, 500).id,
                        variant_id: small,
                        amount: 1,
                      },
                    ],
                  },
                ],
              },
              throwOnError: false,
            }
          )

          expect(errors).toHaveLength(1)
          expect(await storedPrices()).toEqual(before)
        })
      })

      describe("adding prices", () => {
        it("the new ones are gone and the ones they matched go back", async () => {
          await isUndone(addThenFail, {
            data: [
              {
                id: sale.id,
                prices: [
                  { variant_id: small, currency_code: "eur", amount: 1 },
                  {
                    variant_id: small,
                    currency_code: "usd",
                    amount: 2,
                    min_quantity: null,
                    max_quantity: null,
                  },
                  {
                    variant_id: small,
                    currency_code: "uyu",
                    amount: 3,
                    min_quantity: null,
                    max_quantity: null,
                    rules: {
                      item_total: [
                        { operator: "lte", value: 4000.5 },
                        { operator: "gte", value: 2000 },
                      ],
                      region_id: "reg_uy",
                    },
                  },
                ],
              },
              {
                id: outlet.id,
                prices: [
                  {
                    variant_id: small,
                    currency_code: "uyu",
                    amount: 4,
                    min_quantity: null,
                    max_quantity: null,
                  },
                  {
                    variant_id: large,
                    currency_code: "uyu",
                    amount: 5,
                    rules: { region_id: "reg_uy" },
                  },
                ],
              },
            ],
          })
        })
      })

      describe("adding, updating and removing in one batch", () => {
        const matching = (variant_id, currency_code, amount) => ({
          variant_id,
          currency_code,
          amount,
          min_quantity: null,
          max_quantity: null,
        })

        it("different prices of the same variant all go back", async () => {
          const before = await storedPrices()

          await isUndone(batchThenFail, {
            data: {
              id: sale.id,
              create: [
                { variant_id: small, currency_code: "eur", amount: 1 },
                matching(small, "usd", 2),
              ],
              update: [
                {
                  id: priceOf(before, 290).id,
                  variant_id: small,
                  amount: 3,
                  rules: { region_id: "reg_ar" },
                },
              ],
              delete: [priceOf(before, 280).id, priceOf(before, 300.5).id],
            },
          })
        })

        it("a price that is updated and removed goes back", async () => {
          const before = await storedPrices()

          await isUndone(batchThenFail, {
            data: {
              id: sale.id,
              update: [
                {
                  id: priceOf(before, 280).id,
                  variant_id: small,
                  amount: 3,
                  rules: { region_id: "reg_ar" },
                },
              ],
              delete: [priceOf(before, 280).id],
            },
          })
        })

        // As the batch does it when the removal comes first
        it("a price that is removed and then updated goes back", async () => {
          const before = await storedPrices()
          const { id } = priceOf(before, 280)

          await isUndone(removeThenUpdateThenFail, {
            remove: [id],
            update: {
              data: [
                { id: sale.id, prices: [{ id, variant_id: small, amount: 3 }] },
              ],
              variant_price_map: setOf,
            },
          })
        })

        it("a price that is removed and added again goes back", async () => {
          const before = await storedPrices()

          await isUndone(batchThenFail, {
            data: {
              id: sale.id,
              create: [matching(small, "usd", 2)],
              delete: [priceOf(before, 8).id],
            },
          })
        })
      })

      it("a list or a price removed in between stays removed, and the others go back", async () => {
        const before = await storedPrices()
        const variant_price_map = setOf

        const { errors } = await saveThenRemoveThenFail(container).run({
          input: {
            update: {
              data: [
                {
                  id: sale.id,
                  prices: [
                    {
                      id: priceOf(before, 290).id,
                      variant_id: small,
                      amount: 1,
                    },
                  ],
                },
                {
                  id: outlet.id,
                  prices: [
                    {
                      id: priceOf(before, 250).id,
                      variant_id: small,
                      amount: 2,
                    },
                    {
                      id: priceOf(before, 550).id,
                      variant_id: large,
                      amount: 2,
                    },
                  ],
                },
              ],
              variant_price_map,
            },
            create: {
              data: [sale, outlet].map(({ id }) => ({
                id,
                prices: [
                  { variant_id: small, currency_code: "eur", amount: 3 },
                ],
              })),
              variant_price_map,
            },
            remove: { lists: [sale.id], prices: [priceOf(before, 550).id] },
          },
          throwOnError: false,
        })

        expect(errors.map((e) => e.error.message)).toEqual([
          "a later step failed",
        ])
        expect(await storedPrices()).toEqual(
          before.filter(
            (price) => price.price_list_id !== sale.id && price.amount !== 550
          )
        )
      })

      it("a price of the same variant that the save didn't change keeps what someone else saved", async () => {
        const before = await storedPrices()
        const variant_price_map = setOf
        const other = priceOf(before, 300.5)

        const { errors } = await saveThenChangeElsewhereThenFail(container).run(
          {
            input: {
              update: {
                data: [
                  {
                    id: sale.id,
                    prices: [
                      {
                        id: priceOf(before, 290).id,
                        variant_id: small,
                        amount: 1,
                      },
                    ],
                  },
                ],
                variant_price_map,
              },
              create: {
                data: [
                  {
                    id: sale.id,
                    prices: [
                      { variant_id: small, currency_code: "eur", amount: 2 },
                    ],
                  },
                ],
                variant_price_map,
              },
              elsewhere: [
                {
                  price_list_id: sale.id,
                  prices: [
                    { id: other.id, price_set_id: setOf[small], amount: 310 },
                  ],
                },
              ],
            },
            throwOnError: false,
          }
        )

        expect(errors.map((e) => e.error.message)).toEqual([
          "a later step failed",
        ])
        expect(await storedPrices()).toEqual(
          before.map((price) =>
            price.id === other.id ? { ...price, amount: 310 } : price
          )
        )
      })

      it("a save with no prices has nothing to undo", async () => {
        await isUndone(updateThenFail, { data: [] })
        await isUndone(updateThenFail, { data: [{ id: sale.id, prices: [] }] })
        await isUndone(addThenFail, { data: [] })
        await isUndone(addThenFail, { data: [{ id: sale.id, prices: [] }] })
        await isUndone(batchThenFail, {
          data: { id: sale.id, create: [], update: [], delete: [] },
        })
      })

      describe("when nothing fails", () => {
        it("the update leaves and returns what it saved", async () => {
          const before = await storedPrices()
          const old = priceOf(before, 290)

          const { result } = await updateStepOnly(container).run({
            input: {
              data: [
                {
                  id: sale.id,
                  prices: [
                    { id: old.id, variant_id: small, amount: 291 },
                    { variant_id: large, currency_code: "eur", amount: 5 },
                  ],
                },
              ],
              variant_price_map: setOf,
            },
          })

          expect(result).toEqual([
            {
              id: old.id,
              amount: 291,
              price_list_id: sale.id,
              price_set_id: setOf[small],
              raw_amount: expect.anything(),
            },
            expect.objectContaining({
              id: expect.stringMatching(/^price_/),
              amount: 5,
              currency_code: "eur",
              price_list_id: sale.id,
              price_set_id: setOf[large],
            }),
          ])

          const after = await storedPrices()
          expect(after).toHaveLength(11)
          expect(after).toEqual(
            expect.arrayContaining(
              before.map((price) =>
                price.id === old.id ? { ...price, amount: 291 } : price
              )
            )
          )
        })

        it("the add leaves and returns what it saved", async () => {
          const before = await storedPrices()
          const matched = priceOf(before, 8)

          const { result } = await addStepOnly(container).run({
            input: {
              data: [
                {
                  id: sale.id,
                  prices: [
                    { variant_id: large, currency_code: "eur", amount: 5 },
                    {
                      variant_id: small,
                      currency_code: "usd",
                      amount: 9,
                      min_quantity: null,
                      max_quantity: null,
                    },
                  ],
                },
              ],
              variant_price_map: setOf,
            },
          })

          expect(result.map(({ id, amount }) => [id, amount])).toEqual([
            [expect.stringMatching(/^price_/), 5],
            [matched.id, 9],
          ])

          const after = await storedPrices()
          expect(after).toHaveLength(11)
          expect(after).toEqual(
            expect.arrayContaining(
              before.map((price) =>
                price.id === matched.id ? { ...price, amount: 9 } : price
              )
            )
          )
        })
      })
    })
  },
})
