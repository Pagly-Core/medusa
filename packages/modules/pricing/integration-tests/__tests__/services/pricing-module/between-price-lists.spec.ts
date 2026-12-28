import {
  CreatePricesDTO,
  IPricingModuleService,
} from "@medusajs/framework/types"
import {
  Modules,
  PriceListStatus,
  PriceListType,
} from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(30000)

const { SALE, OVERRIDE } = PriceListType

const MEMBER = { customer: { groups: { id: ["members"] } } }
const MEMBERS_ONLY = { "customer.groups.id": ["members"] }

/**
 * Pagly: several price lists of a store reach one shopper. The lowest wins
 * between lists; a list's own conditions decide only inside that list.
 */
moduleIntegrationTestRunner<IPricingModuleService>({
  moduleName: Modules.PRICING,
  testSuite: ({ service }) => {
    describe("calculatePrices with several matching price lists", () => {
      const lamp = async (prices: CreatePricesDTO[] = []) => {
        const { id } = await service.createPriceSets({
          prices: [{ currency_code: "uyu", amount: 18900 }, ...prices],
        })
        return id
      }

      const list = async (
        priceSetId: string,
        type: PriceListType,
        prices: number | Omit<CreatePricesDTO, "currency_code">[],
        rules: Record<string, string[]> = {}
      ) => {
        const [{ id }] = await service.createPriceLists([
          {
            title: "List",
            description: "List",
            type,
            status: PriceListStatus.ACTIVE,
            rules,
            prices: (typeof prices === "number"
              ? [{ amount: prices }]
              : prices
            ).map((price) => ({
              ...price,
              currency_code: "uyu",
              price_set_id: priceSetId,
            })),
          },
        ])
        return id
      }

      const pays = async (priceSetId: string, context: object = {}) => {
        const [price] = await service.calculatePrices(
          { id: [priceSetId] },
          { context: { currency_code: "uyu", ...context } as any }
        )
        return {
          amount: price.calculated_amount,
          list: price.calculated_price?.price_list_id,
          before: price.original_amount,
        }
      }

      it.each([
        ["sale", SALE, 18900],
        ["override", OVERRIDE, 17010],
      ])(
        "charges a member the public sale when it is lower than the members' %s list",
        async (_name, type, before) => {
          const id = await lamp()
          const publicSale = await list(id, SALE, 15120)
          await list(id, type, 17010, MEMBERS_ONLY)

          expect(await pays(id, MEMBER)).toEqual({
            amount: 15120,
            list: publicSale,
            before,
          })
          expect(await pays(id)).toEqual({
            amount: 15120,
            list: publicSale,
            before: 18900,
          })
        }
      )

      it.each([
        ["sale", SALE, 18900],
        ["override", OVERRIDE, 14000],
      ])(
        "charges a member the members' %s list when it is lower than the public sale",
        async (_name, type, before) => {
          const id = await lamp()
          await list(id, SALE, 15120)
          const members = await list(id, type, 14000, MEMBERS_ONLY)

          expect(await pays(id, MEMBER)).toEqual({
            amount: 14000,
            list: members,
            before,
          })
          expect((await pays(id)).amount).toBe(15120)
        }
      )

      it("takes the lowest of several override lists, whatever their conditions", async () => {
        const id = await lamp()
        const everyone = await list(id, OVERRIDE, 15000)
        await list(id, OVERRIDE, 17000, MEMBERS_ONLY)

        expect(await pays(id, MEMBER)).toEqual({
          amount: 15000,
          list: everyone,
          before: 15000,
        })
      })

      it("keeps an override list dearer than the product's own price", async () => {
        const id = await lamp()
        const dearer = await list(id, OVERRIDE, 21000, MEMBERS_ONLY)

        expect(await pays(id, MEMBER)).toEqual({
          amount: 21000,
          list: dearer,
          before: 21000,
        })
        expect((await pays(id)).amount).toBe(18900)
      })

      it("takes a sale off a dearer override list, as off any price", async () => {
        const id = await lamp()
        const sale = await list(id, SALE, 15120)
        await list(id, OVERRIDE, 21000, MEMBERS_ONLY)

        expect(await pays(id, MEMBER)).toEqual({
          amount: 15120,
          list: sale,
          before: 21000,
        })
      })

      it("ignores a sale that is above the lowest override", async () => {
        const id = await lamp()
        await list(id, SALE, 17500, {
          ...MEMBERS_ONLY,
          region_id: ["uy"],
        })
        const members = await list(id, OVERRIDE, 17010, MEMBERS_ONLY)

        expect(await pays(id, { ...MEMBER, region_id: "uy" })).toEqual({
          amount: 17010,
          list: members,
          before: 17010,
        })
      })

      it("keeps a list's region price over the same list's general one, even dearer", async () => {
        const id = await lamp()
        const sale = await list(id, SALE, [
          { amount: 10000 },
          { amount: 16000, rules: { region_id: "uy" } },
        ])

        expect(await pays(id, { region_id: "uy" })).toEqual({
          amount: 16000,
          list: sale,
          before: 18900,
        })
      })

      it("compares each list by the price it gives this shopper", async () => {
        const id = await lamp()
        await list(id, SALE, [
          { amount: 10000 },
          { amount: 17000, rules: { region_id: "uy" } },
        ])
        const other = await list(id, SALE, 16000)

        expect(await pays(id, { region_id: "uy" })).toEqual({
          amount: 16000,
          list: other,
          before: 18900,
        })
      })

      it("compares the lists at the quantity asked for", async () => {
        const id = await lamp()
        const byQuantity = await list(
          id,
          SALE,
          [
            { amount: 17000, max_quantity: 9 },
            { amount: 12000, min_quantity: 10 },
          ],
          MEMBERS_ONLY
        )
        const sale = await list(id, SALE, 15120)

        expect(await pays(id, { ...MEMBER, quantity: 1 })).toMatchObject({
          amount: 15120,
          list: sale,
        })
        expect(await pays(id, { ...MEMBER, quantity: 10 })).toMatchObject({
          amount: 12000,
          list: byQuantity,
        })
      })

      it("keeps the most specific of the product's own prices, even dearer", async () => {
        const id = await lamp([
          { currency_code: "uyu", amount: 20000, rules: { region_id: "uy" } },
        ])

        expect((await pays(id, { region_id: "uy" })).amount).toBe(20000)
      })
    })
  },
})
