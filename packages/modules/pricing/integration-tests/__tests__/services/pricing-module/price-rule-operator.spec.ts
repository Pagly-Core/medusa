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
 * Pagly: two prices are the same one only when their rules are, and a rule is
 * its attribute, its operator and its value. A store that charges 250 up to
 * 4000 and ships free from 4000 has two prices that share the 4000.
 */
moduleIntegrationTestRunner<IPricingModuleService>({
  moduleName: Modules.PRICING,
  testSuite: ({ service }) => {
    describe("PricingModule Service - prices told apart by their rules' operators", () => {
      const upTo4000 = {
        amount: 250,
        currency_code: "uyu",
        rules: { item_total: [{ operator: "lte", value: 4000 }] },
      } as CreatePricesDTO
      const from4001 = {
        amount: 150,
        currency_code: "uyu",
        rules: { item_total: [{ operator: "gte", value: 4001 }] },
      } as CreatePricesDTO
      const freeFrom4000 = {
        amount: 0,
        currency_code: "uyu",
        rules: { item_total: [{ operator: "gte", value: 4000 }] },
      } as CreatePricesDTO

      /** Each call gives a price of its own: the service writes on the ones it takes. */
      const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

      const createSet = async (...prices: CreatePricesDTO[]) =>
        await service.createPriceSets({
          prices: copy(prices),
        } as CreatePriceSetDTO)

      const pricesOf = async (
        filters: Record<string, unknown>
      ): Promise<PriceDTO[]> =>
        await service.listPrices(filters, {
          relations: ["price_rules"],
          order: { amount: "DESC" },
        })

      /** A price as "250 when item_total lte 4000". */
      const said = (price: PriceDTO) =>
        [
          Number(price.amount),
          "when",
          (price.price_rules ?? [])
            .map((rule) => `${rule.attribute} ${rule.operator} ${rule.value}`)
            .sort()
            .join(" and "),
        ].join(" ")

      const amountAt = async (priceSetId: string, itemTotal: number) => {
        const [price] = await service.calculatePrices(
          { id: [priceSetId] },
          { context: { currency_code: "uyu", item_total: itemTotal } }
        )

        return price?.calculated_amount
      }

      const ALL_THREE = [
        "250 when item_total lte 4000",
        "150 when item_total gte 4001",
        "0 when item_total gte 4000",
      ]

      it("creates a price up to an amount and another from the same amount", async () => {
        const set = await createSet(upTo4000, from4001, freeFrom4000)

        const prices = await pricesOf({ price_set_id: set.id })

        expect(prices.map(said)).toEqual(ALL_THREE)
      })

      it("keeps a stored price when an update adds one with the same value and another operator", async () => {
        const set = await createSet(upTo4000, from4001)
        const [stored250, stored150] = await pricesOf({ price_set_id: set.id })

        await service.updatePriceSets(set.id, {
          prices: copy([
            { id: stored250.id, ...upTo4000 },
            { id: stored150.id, ...from4001 },
            freeFrom4000,
          ]),
        })

        const prices = await pricesOf({ price_set_id: set.id })

        expect(prices.map(said)).toEqual(ALL_THREE)
        expect(prices.slice(0, 2).map((price) => price.id)).toEqual([
          stored250.id,
          stored150.id,
        ])
      })

      it("prices every amount, and at the shared one takes the lowest price", async () => {
        const set = await createSet(upTo4000, from4001, freeFrom4000)

        expect(await amountAt(set.id, 3500)).toEqual(250)
        expect(await amountAt(set.id, 4000)).toEqual(0)
        expect(await amountAt(set.id, 4500)).toEqual(0)
      })

      it("takes the lowest price at the shared amount whatever order they are written in", async () => {
        const set = await createSet(freeFrom4000, from4001, upTo4000)

        expect(await amountAt(set.id, 3500)).toEqual(250)
        expect(await amountAt(set.id, 4000)).toEqual(0)
        expect(await amountAt(set.id, 4500)).toEqual(0)
      })

      it("tells each operator apart on the same value", async () => {
        const operators = ["gte", "lte", "gt", "lt", "eq"]
        const set = await createSet(
          ...operators.map(
            (operator, index) =>
              ({
                amount: 50 - index,
                currency_code: "uyu",
                rules: { item_total: [{ operator, value: 4000 }] },
              } as CreatePricesDTO)
          )
        )

        const prices = await pricesOf({ price_set_id: set.id })

        expect(prices.map((price) => price.price_rules![0].operator)).toEqual(
          operators
        )
      })

      it("takes the same rules in another order as the same price", async () => {
        const set = await createSet(
          {
            amount: 100,
            currency_code: "uyu",
            rules: {
              region_id: "reg_1",
              item_total: [
                { operator: "gte", value: 2000 },
                { operator: "lte", value: 4000 },
              ],
            },
          } as CreatePricesDTO,
          {
            amount: 200,
            currency_code: "uyu",
            rules: {
              item_total: [
                { operator: "lte", value: 4000 },
                { operator: "gte", value: 2000 },
              ],
              region_id: "reg_1",
            },
          } as CreatePricesDTO
        )

        const prices = await pricesOf({ price_set_id: set.id })

        expect(prices.map(said)).toEqual([
          "200 when item_total gte 2000 and item_total lte 4000 and region_id eq reg_1",
        ])
      })

      it("keeps the later of two prices with the same rules, and both bounds of a price that has two", async () => {
        const between = (amount: number) =>
          ({
            amount,
            currency_code: "uyu",
            rules: {
              item_total: [
                { operator: "gte", value: 2000 },
                { operator: "lte", value: 4000 },
              ],
            },
          } as CreatePricesDTO)
        const set = await createSet(between(100), between(200))

        const prices = await pricesOf({ price_set_id: set.id })

        expect(prices.map(said)).toEqual([
          "200 when item_total gte 2000 and item_total lte 4000",
        ])
        expect(await amountAt(set.id, 1999)).toBeUndefined()
        expect(await amountAt(set.id, 3000)).toEqual(200)
        expect(await amountAt(set.id, 4001)).toBeUndefined()
      })

      it("takes a rule with no operator as eq", async () => {
        const set = await createSet(
          {
            amount: 100,
            currency_code: "uyu",
            rules: { item_total: "4000" },
          },
          {
            amount: 200,
            currency_code: "uyu",
            rules: { item_total: [{ operator: "eq", value: 4000 }] },
          } as CreatePricesDTO
        )

        const prices = await pricesOf({ price_set_id: set.id })

        expect(prices.map(said)).toEqual(["200 when item_total eq 4000"])
      })

      describe("against the prices already stored", () => {
        // A stored price has every key, so only an input that has them too is matched to it.
        const price = (amount: number, price_set_id?: string) => ({
          amount,
          currency_code: "uyu",
          min_quantity: null,
          max_quantity: null,
          rules: { region_id: "reg_1" },
          ...(price_set_id ? { price_set_id } : {}),
        })

        it("addPrices updates the stored price when the rule comes with no operator", async () => {
          const set = await createSet(price(100))
          const [stored] = await pricesOf({ price_set_id: set.id })

          await service.addPrices({ priceSetId: set.id, prices: [price(200)] })

          const prices = await pricesOf({ price_set_id: set.id })
          expect(prices.map(said)).toEqual(["200 when region_id eq reg_1"])
          expect(prices[0].id).toEqual(stored.id)
        })

        it("addPrices updates the stored price when its rules come in another order", async () => {
          const rules = [
            { operator: "gte", value: 2000 },
            { operator: "lte", value: 4000 },
          ]
          const set = await createSet({
            ...price(100),
            rules: { item_total: rules },
          } as unknown as CreatePricesDTO)
          const [stored] = await pricesOf({ price_set_id: set.id })

          await service.addPrices({
            priceSetId: set.id,
            prices: [
              { ...price(200), rules: { item_total: [...rules].reverse() } },
            ] as any,
          })

          const prices = await pricesOf({ price_set_id: set.id })
          expect(prices.map(said)).toEqual([
            "200 when item_total gte 2000 and item_total lte 4000",
          ])
          expect(prices[0].id).toEqual(stored.id)
        })

        it("addPriceListPrices and updatePriceListPrices update the stored price when the rule comes with no operator", async () => {
          const set = await service.createPriceSets({})
          const [list] = await service.createPriceLists([
            {
              title: "Wholesale",
              description: "Wholesale",
              prices: [price(100, set.id)] as any,
            },
          ])
          const [stored] = await pricesOf({ price_list_id: [list.id] })

          await service.addPriceListPrices([
            { price_list_id: list.id, prices: [price(200, set.id)] as any },
          ])
          const added = await pricesOf({ price_list_id: [list.id] })

          await service.updatePriceListPrices([
            { price_list_id: list.id, prices: [price(300, set.id)] as any },
          ])
          const updated = await pricesOf({ price_list_id: [list.id] })

          expect(added.map(said)).toEqual(["200 when region_id eq reg_1"])
          expect(updated.map(said)).toEqual(["300 when region_id eq reg_1"])
          expect([added[0].id, updated[0].id]).toEqual([stored.id, stored.id])
        })

        it("adds a price beside a stored one with the same value and another operator", async () => {
          const bounds = { min_quantity: null, max_quantity: null }
          const set = await createSet({ ...upTo4000, ...bounds })

          await service.addPrices({
            priceSetId: set.id,
            prices: copy([{ ...freeFrom4000, ...bounds }]),
          })

          const prices = await pricesOf({ price_set_id: set.id })

          expect(prices.map(said)).toEqual([ALL_THREE[0], ALL_THREE[2]])
        })

        it("a price list keeps a price up to an amount and another from the same amount", async () => {
          const set = await service.createPriceSets({})
          const inList = (one: CreatePricesDTO) => ({
            ...copy(one),
            price_set_id: set.id,
            min_quantity: null,
            max_quantity: null,
          })
          const [list] = await service.createPriceLists([
            {
              title: "Wholesale",
              description: "Wholesale",
              prices: [inList(upTo4000)] as any,
            },
          ])

          await service.addPriceListPrices([
            { price_list_id: list.id, prices: [inList(freeFrom4000)] as any },
          ])

          const prices = await pricesOf({ price_list_id: [list.id] })
          expect(prices.map(said)).toEqual([ALL_THREE[0], ALL_THREE[2]])
        })
      })
    })
  },
})
