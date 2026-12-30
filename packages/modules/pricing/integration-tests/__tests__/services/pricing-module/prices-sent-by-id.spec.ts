import {
  CreatePriceSetDTO,
  CreatePricesDTO,
  IPricingModuleService,
  PriceDTO,
} from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(30000)

/**
 * Pagly: a price sent with its id is that price, whatever else is sent of it.
 * Two of them that say only their amount are two prices, and what isn't said
 * of a price stays as it is stored.
 */
moduleIntegrationTestRunner<IPricingModuleService>({
  moduleName: Modules.PRICING,
  testSuite: ({ service }) => {
    describe("PricingModule Service - prices sent by id", () => {
      const inRegion = (
        amount: number,
        operator?: string,
        value?: number,
        region_id = "reg_1"
      ) =>
        ({
          amount,
          currency_code: "uyu",
          rules: {
            region_id,
            ...(operator ? { item_total: [{ operator, value }] } : {}),
          },
        } as CreatePricesDTO)
      const units = (
        amount: number,
        min_quantity: number | null,
        max_quantity: number | null
      ) => ({ amount, currency_code: "uyu", min_quantity, max_quantity })

      const pricesOf = async (
        filters: Record<string, unknown>
      ): Promise<PriceDTO[]> =>
        await service.listPrices(filters, {
          relations: ["price_rules"],
          order: { amount: "DESC" },
        })

      /** A price as "250 for region_id eq reg_1 and item_total lte 4000". */
      const said = (price: PriceDTO) => {
        const rules = (price.price_rules ?? [])
          .map((rule) => `${rule.attribute} ${rule.operator} ${rule.value}`)
          .sort()
        expect((price as any).rules_count).toEqual(rules.length)

        return [Number(price.amount), ...(rules.length ? ["for"] : [])]
          .concat(rules.join(" and ") as any)
          .filter((part) => part !== "")
          .join(" ")
      }

      /** A price as "90 from 1 to 9". */
      const saidUnits = ({ amount, min_quantity, max_quantity }: PriceDTO) =>
        `${Number(amount)} from ${min_quantity ?? "any"} to ${
          max_quantity ?? "any"
        }`

      const createSet = async (...prices: CreatePricesDTO[]) =>
        await service.createPriceSets({ prices } as CreatePriceSetDTO)

      describe("in a price set", () => {
        const setWithConditions = async (region?: string) => {
          const set = await createSet(
            inRegion(250, "lte", 4000, region),
            inRegion(150, "gte", 4001, region),
            { amount: 7, currency_code: "usd" }
          )
          const stored = await pricesOf({ price_set_id: set.id })

          return { id: set.id, stored, ids: stored.map((price) => price.id) }
        }

        it("keeps every price, and its conditions, when only their ids and amounts are sent", async () => {
          const { id, ids } = await setWithConditions()

          await service.updatePriceSets(id, {
            prices: [
              { id: ids[0], amount: 260 },
              { id: ids[1], amount: 160 },
              { id: ids[2], amount: 8 },
            ],
          })

          const prices = await pricesOf({ price_set_id: id })
          expect(prices.map(said)).toEqual([
            "260 for item_total lte 4000 and region_id eq reg_1",
            "160 for item_total gte 4001 and region_id eq reg_1",
            "8",
          ])
          expect(prices.map((price) => price.id)).toEqual(ids)
        })

        it("does so too when they are sent with their currency", async () => {
          const { id, ids } = await setWithConditions()

          await service.updatePriceSets(id, {
            prices: [
              { id: ids[0], currency_code: "UYU", amount: 260 },
              { id: ids[1], currency_code: "uyu", amount: 160 },
              { id: ids[2], currency_code: "usd", amount: 8 },
            ],
          })

          const prices = await pricesOf({ price_set_id: id })
          expect(prices.map(said)).toEqual([
            "260 for item_total lte 4000 and region_id eq reg_1",
            "160 for item_total gte 4001 and region_id eq reg_1",
            "8",
          ])
        })

        it("does so for each set of one call", async () => {
          const [one, other] = [
            await setWithConditions("reg_1"),
            await setWithConditions("reg_2"),
          ]

          await service.upsertPriceSets(
            [one, other].map(({ id, ids }, index) => ({
              id,
              prices: ids.map((priceId, place) => ({
                id: priceId,
                amount: 300 + index * 10 - place,
              })),
            }))
          )

          expect(
            (await pricesOf({ price_set_id: one.id })).map(said)
          ).toEqual([
            "300 for item_total lte 4000 and region_id eq reg_1",
            "299 for item_total gte 4001 and region_id eq reg_1",
            "298",
          ])
          expect(
            (await pricesOf({ price_set_id: other.id })).map(said)
          ).toEqual([
            "310 for item_total lte 4000 and region_id eq reg_2",
            "309 for item_total gte 4001 and region_id eq reg_2",
            "308",
          ])
        })

        it("still removes a stored price that isn't sent", async () => {
          const { id, ids } = await setWithConditions()

          await service.updatePriceSets(id, {
            prices: [
              { id: ids[0], amount: 260 },
              { id: ids[1], amount: 160 },
            ],
          })

          expect(
            (await pricesOf({ price_set_id: id })).map((price) => price.id)
          ).toEqual(ids.slice(0, 2))
        })

        it("swaps the conditions of two prices", async () => {
          const { id, ids } = await setWithConditions()

          await service.updatePriceSets(id, {
            prices: [
              { id: ids[0], ...inRegion(250, "gte", 4001) },
              { id: ids[1], ...inRegion(150, "lte", 4000) },
            ],
          })

          const prices = await pricesOf({ price_set_id: id })
          expect(prices.map(said)).toEqual([
            "250 for item_total gte 4001 and region_id eq reg_1",
            "150 for item_total lte 4000 and region_id eq reg_1",
          ])
          expect(prices.map((price) => price.id)).toEqual(ids.slice(0, 2))
        })

        it("takes the later of a price sent by id and the same one sent without it", async () => {
          const { id, ids } = await setWithConditions()

          await service.updatePriceSets(id, {
            prices: [
              { id: ids[0], amount: 260 },
              { id: ids[1], amount: 160 },
              inRegion(140, "gte", 4001),
            ],
          })

          const prices = await pricesOf({ price_set_id: id })
          expect(prices.map(said)).toEqual([
            "260 for item_total lte 4000 and region_id eq reg_1",
            "140 for item_total gte 4001 and region_id eq reg_1",
          ])
          expect(prices.map((price) => price.id)).toEqual(ids.slice(0, 2))
        })
      })

      describe("in a price list", () => {
        const listWithSteps = async () => {
          const set = await service.createPriceSets({})
          const [list] = await service.createPriceLists([
            {
              title: "Wholesale",
              description: "Wholesale",
              prices: [
                { ...units(90, 1, 9), price_set_id: set.id },
                { ...units(80, 10, null), price_set_id: set.id },
              ] as any,
            },
          ])
          const stored = await pricesOf({ price_list_id: [list.id] })

          return {
            save: async (prices: Record<string, unknown>[]) =>
              await service.updatePriceListPrices([
                {
                  price_list_id: list.id,
                  prices: prices.map((price) => ({
                    ...price,
                    price_set_id: set.id,
                  })) as any,
                },
              ]),
            now: async () => await pricesOf({ price_list_id: [list.id] }),
            ids: stored.map((price) => price.id),
          }
        }

        it("changes both prices when they are sent without their units", async () => {
          const { save, now, ids } = await listWithSteps()

          await save([
            { id: ids[0], amount: 85, currency_code: "uyu" },
            { id: ids[1], amount: 75, currency_code: "uyu" },
          ])

          const prices = await now()
          expect(prices.map(saidUnits)).toEqual([
            "85 from 1 to 9",
            "75 from 10 to any",
          ])
          expect(prices.map((price) => price.id)).toEqual(ids)
        })

        it("swaps the units of two prices, each keeping its id", async () => {
          const { save, now, ids } = await listWithSteps()

          await save([
            { id: ids[0], ...units(90, 10, null) },
            { id: ids[1], ...units(80, 1, 9) },
          ])

          const prices = await now()
          expect(prices.map(saidUnits)).toEqual([
            "90 from 10 to any",
            "80 from 1 to 9",
          ])
          expect(prices.map((price) => price.id)).toEqual(ids)
        })

        it("adds a price for the units that another one of the save leaves", async () => {
          const { save, now, ids } = await listWithSteps()

          await save([
            { id: ids[0], ...units(90, 1, 4) },
            { id: ids[1], amount: 80 },
            units(85, 1, 9),
          ])

          const prices = await now()
          expect(prices.map(saidUnits)).toEqual([
            "90 from 1 to 4",
            "85 from 1 to 9",
            "80 from 10 to any",
          ])
          expect(prices[0].id).toEqual(ids[0])
          expect(prices[2].id).toEqual(ids[1])
        })

        it("takes the later of a price sent by id and the same one sent without it", async () => {
          const { save, now, ids } = await listWithSteps()

          await save([
            { id: ids[0], amount: 85 },
            { id: ids[1], amount: 75 },
            units(70, 10, null),
          ])

          const prices = await now()
          expect(prices.map(saidUnits)).toEqual([
            "85 from 1 to 9",
            "70 from 10 to any",
          ])
          expect(prices.map((price) => price.id)).toEqual(ids)
        })
      })
    })
  },
})
