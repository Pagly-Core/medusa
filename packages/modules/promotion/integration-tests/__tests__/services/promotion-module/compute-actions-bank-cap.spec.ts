import { IPromotionModuleService } from "@medusajs/framework/types"
import {
  Modules,
  PromotionStatus,
  PromotionType,
} from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner, SuiteOptions } from "@medusajs/test-utils"
import { COMBINES_WITH_ALL } from "../../../__fixtures__/promotion"

jest.setTimeout(30000)

/**
 * Pagly: a bank promotion promises "15%, up to $ 2.000" of what the shopper
 * pays, IVA included, as the product page shows it. Every number here is what
 * the shopper reads.
 */
moduleIntegrationTestRunner({
  moduleName: Modules.PROMOTION,
  testSuite: ({ service }: SuiteOptions<IPromotionModuleService>) => {
    const line = (id: string, price: number, rate = 22) => ({
      id,
      quantity: 1,
      subtotal: price / (1 + rate / 100),
      original_total: price,
      is_discountable: true,
      product: { id: `prod_${id}` },
    })

    const bank = (extra: Record<string, unknown> = {}) =>
      service.createPromotions({
        code: "ITAU15",
        type: PromotionType.BANK,
        status: PromotionStatus.ACTIVE,
        is_automatic: true,
        application_method: {
          type: "percentage",
          target_type: "items",
          allocation: "across",
          value: 15,
        },
        metadata: {
          bank_max_amount: 2000,
          bank_currency_code: "uyu",
          ...COMBINES_WITH_ALL,
        },
        ...extra,
      } as any)

    /** What each code takes off, with the IVA in the price. */
    const takenOff = async (
      items: ReturnType<typeof line>[],
      codes = ["ITAU15"]
    ) => {
      const actions = JSON.parse(
        JSON.stringify(
          await service.computeActions(codes, {
            currency_code: "uyu",
            items,
          } as any)
        )
      )
      const off: Record<string, number> = {}
      for (const action of actions) {
        if (action.action !== "addItemAdjustment") {
          continue
        }
        const item = items.find(({ id }) => id === action.item_id)!
        const amount = action.is_tax_inclusive
          ? action.amount
          : (action.amount * item.original_total) / item.subtotal
        off[action.code] = (off[action.code] ?? 0) + amount
      }
      return off
    }

    describe("Promotion Service: a bank promotion's cap", () => {
      it.each([
        ["a ring of $ 14.500", 14500, 2000],
        ["a ring of $ 68.900", 68900, 2000],
        ["a ring under the cap, $ 10.000", 10000, 1500],
      ])("takes off %s what its page promises", async (_label, price, off) => {
        await bank()
        expect((await takenOff([line("ring", price)])).ITAU15).toBeCloseTo(
          off,
          6
        )
      })

      it("takes off the same before the address is known, with no IVA worked out yet", async () => {
        await bank()
        expect((await takenOff([line("ring", 14500, 0)])).ITAU15).toBeCloseTo(
          2000,
          6
        )
      })

      it("counts the cap once over a cart, whatever IVA each line has", async () => {
        await bank()
        expect(
          (
            await takenOff([
              line("ring", 14500),
              line("vitamins", 10000, 10),
              line("book", 5000, 0),
            ])
          ).ITAU15
        ).toBeCloseTo(2000, 6)
      })

      it("says the IVA is in what it takes off, so an address that comes later can't add it", async () => {
        await bank()
        const actions = JSON.parse(
          JSON.stringify(
            await service.computeActions(["ITAU15"], {
              currency_code: "uyu",
              items: [line("ring", 14500)],
            } as any)
          )
        )
        expect(actions).toEqual([
          expect.objectContaining({
            action: "addItemAdjustment",
            code: "ITAU15",
            is_tax_inclusive: true,
          }),
        ])
        expect(actions[0].amount).toBeCloseTo(2000, 6)
      })

      it("leaves the promotion after it the price the shopper still pays", async () => {
        await bank()
        await service.createPromotions({
          code: "TEN",
          type: PromotionType.STANDARD,
          status: PromotionStatus.ACTIVE,
          is_automatic: false,
          metadata: COMBINES_WITH_ALL,
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 10,
          },
        } as any)

        // $ 14.500 less the bank's $ 2.000 is $ 12.500, and 10% of that $ 1.250.
        const off = await takenOff([line("ring", 14500)], ["ITAU15", "TEN"])
        expect(off.ITAU15).toBeCloseTo(2000, 6)
        expect(off.TEN).toBeCloseTo(1250, 6)
      })

      it("discounts what a promotion before it left, up to the cap", async () => {
        await bank()
        await service.createPromotions({
          code: "TWENTY",
          type: PromotionType.STANDARD,
          status: PromotionStatus.ACTIVE,
          is_automatic: false,
          metadata: COMBINES_WITH_ALL,
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 20,
          },
        } as any)

        // $ 15.000 less 20% is $ 12.000, and 15% of that $ 1.800, under the cap.
        const small = await takenOff([line("ring", 15000)], ["ITAU15", "TWENTY"])
        expect(small.TWENTY).toBeCloseTo(3000, 6)
        expect(small.ITAU15).toBeCloseTo(1800, 6)

        // $ 20.000 less 20% is $ 16.000: 15% would be $ 2.400, over it.
        const large = await takenOff([line("ring", 20000)], ["ITAU15", "TWENTY"])
        expect(large.ITAU15).toBeCloseTo(2000, 6)
      })
    })
  },
})
