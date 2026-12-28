import { IPromotionModuleService } from "@medusajs/framework/types"
import {
  CampaignBudgetType,
  Modules,
  PromotionStatus,
  PromotionType,
} from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner, SuiteOptions } from "@medusajs/test-utils"

jest.setTimeout(30000)

/**
 * Pagly: two discounts combine on a product only when both allow it. If they
 * don't, the product gets the biggest, and a code still counts on the products
 * with no other discount.
 */
moduleIntegrationTestRunner({
  moduleName: Modules.PROMOTION,
  testSuite: ({ service }: SuiteOptions<IPromotionModuleService>) => {
    const line = (id: string, price: number, extra = {}) => ({
      id,
      quantity: 1,
      subtotal: price,
      original_total: price,
      is_discountable: true,
      product: { id: `prod_${id}` },
      ...extra,
    })

    const create = (
      code: string,
      value: number,
      {
        method = {},
        combines_with,
        metadata = {},
        ...rest
      }: Record<string, any> = {}
    ) =>
      service.createPromotions({
        code,
        type: PromotionType.STANDARD,
        status: PromotionStatus.ACTIVE,
        application_method: {
          type: "percentage",
          target_type: "items",
          allocation: "across",
          value,
          ...method,
        },
        metadata: { ...metadata, ...(combines_with ? { combines_with } : {}) },
        ...rest,
      } as any)

    const volume = (value: number, extra: Record<string, any> = {}) =>
      create("REMERAS", value, {
        type: PromotionType.OFFER,
        is_automatic: true,
        metadata: { combination_kind: "volume" },
        method: {
          allocation: "each",
          max_quantity: 1000,
          target_rules: [
            {
              attribute: "items.pagly_offer",
              operator: "eq",
              values: ["offer_1:3"],
            },
          ],
        },
        ...extra,
      })

    const compute = async (codes: string[], context: Record<string, any>) => {
      const actions = JSON.parse(
        JSON.stringify(
          await service.computeActions(codes, {
            currency_code: "uyu",
            ...context,
          } as any)
        )
      )
      const off: Record<string, Record<string, number>> = {}
      for (const action of actions) {
        if (action.action === "addItemAdjustment") {
          off[action.item_id] = {
            ...off[action.item_id],
            [action.code]: action.amount,
          }
        }
      }
      return { actions, off }
    }

    const tagged = { pagly_offer: "offer_1:3" }

    describe("Promotion Service: combinations", () => {
      it("gives each product its biggest discount, and the code on the rest", async () => {
        await create("BIENVENIDA10", 10)
        await volume(15)

        const { off } = await compute(["BIENVENIDA10"], {
          items: [line("remera", 1000, tagged), line("gorro", 1000)],
        })

        expect(off).toEqual({
          remera: { REMERAS: 150 },
          gorro: { BIENVENIDA10: 100 },
        })
      })

      it("takes both off when both allow it", async () => {
        await create("BIENVENIDA10", 10, { combines_with: ["volume"] })
        await volume(15, {
          metadata: { combination_kind: "volume", combines_with: ["code"] },
        })

        const { off } = await compute(["BIENVENIDA10"], {
          items: [line("remera", 1000, tagged)],
        })

        expect(off).toEqual({ remera: { REMERAS: 150, BIENVENIDA10: 85 } })
      })

      it("doesn't combine when only one allows it", async () => {
        await create("BIENVENIDA10", 10, { combines_with: ["volume"] })
        await volume(15)

        const { off } = await compute(["BIENVENIDA10"], {
          items: [line("remera", 1000, tagged)],
        })

        expect(off).toEqual({ remera: { REMERAS: 150 } })
      })

      it("says which code lost on every product, and keeps no other word about it", async () => {
        await create("BIENVENIDA10", 10)
        await volume(15)

        const { actions } = await compute(["BIENVENIDA10"], {
          items: [line("remera", 1000, tagged)],
        })

        expect(actions).toEqual([
          expect.objectContaining({
            action: "addItemAdjustment",
            code: "REMERAS",
          }),
          { action: "promotionNotCombined", code: "BIENVENIDA10" },
        ])
      })

      it("takes a fixed amount off only the products it wins", async () => {
        await create("MENOS300", 300, {
          method: { type: "fixed", currency_code: "uyu" },
        })
        await volume(20)

        const { off } = await compute(["MENOS300"], {
          items: [line("remera", 1000, tagged), line("gorro", 1000)],
        })

        expect(off).toEqual({
          remera: { REMERAS: 200 },
          gorro: { MENOS300: 300 },
        })
      })

      it("weighs a bank promotion with its cap", async () => {
        await create("ITAU50", 50, {
          type: PromotionType.BANK,
          is_automatic: true,
          metadata: { bank_max_amount: 100, bank_currency_code: "uyu" },
        })
        await volume(15)

        const { off } = await compute(["ITAU50"], {
          items: [line("remera", 1000, tagged)],
        })

        expect(off).toEqual({ remera: { REMERAS: 150 } })
      })

      it("falls back to the next discount when a budget runs out", async () => {
        const [campaign] = await service.createCampaigns([
          {
            name: "Corta",
            campaign_identifier: "corta",
            budget: {
              type: CampaignBudgetType.SPEND,
              limit: 50,
              currency_code: "uyu",
            },
          },
        ] as any)
        await create("GRANDE30", 30, { campaign_id: campaign.id })
        await create("CHICO10", 10)

        const { actions, off } = await compute(["GRANDE30", "CHICO10"], {
          items: [line("gorro", 1000)],
        })

        expect(off).toEqual({ gorro: { CHICO10: 100 } })
        expect(actions).toContainEqual({
          action: "campaignBudgetExceeded",
          code: "GRANDE30",
        })
      })

      it("drops a buy X get Y only on the product another discount wins", async () => {
        await create("LLEVA2", 20, {
          type: PromotionType.BUYGET,
          method: {
            allocation: "each",
            max_quantity: 1,
            buy_rules_min_quantity: 1,
            apply_to_quantity: 1,
            buy_rules: [
              {
                attribute: "items.product.id",
                operator: "eq",
                values: ["prod_gorro"],
              },
            ],
            target_rules: [
              {
                attribute: "items.product.id",
                operator: "eq",
                values: ["prod_remera"],
              },
            ],
          },
        })
        await volume(30)

        const { off } = await compute(["LLEVA2"], {
          items: [line("remera", 1000, tagged), line("gorro", 1000)],
        })

        expect(off).toEqual({ remera: { REMERAS: 300 } })
      })

      it("keeps the product discount, not the free shipping, when they don't combine", async () => {
        await create("ENVIOGRATIS", 100, {
          method: { target_type: "shipping_methods" },
        })
        await create("BIENVENIDA10", 10, { combines_with: [] })
        const codes = ["ENVIOGRATIS", "BIENVENIDA10"]
        const shipping_methods = [
          { id: "envio", subtotal: 300, original_total: 300 },
        ]

        const together = await compute(codes, {
          items: [line("gorro", 1000)],
          shipping_methods,
        })
        expect(together.off).toEqual({ gorro: { BIENVENIDA10: 100 } })
        expect(together.actions).toContainEqual({
          action: "promotionNotCombined",
          code: "ENVIOGRATIS",
        })

        // The code takes nothing off this cart, so nothing holds the shipping.
        const alone = await compute(codes, {
          items: [line("gorro", 1000, { is_discountable: false })],
          shipping_methods,
        })
        expect(alone.actions).toEqual([
          expect.objectContaining({
            action: "addShippingMethodAdjustment",
            code: "ENVIOGRATIS",
            amount: 300,
          }),
        ])
      })

      it("keeps free shipping beside a product discount from the start", async () => {
        await create("BIENVENIDA10", 10)
        await create("ENVIOGRATIS", 100, {
          is_automatic: true,
          method: { target_type: "shipping_methods", allocation: "across" },
        })

        const { actions, off } = await compute(["BIENVENIDA10"], {
          items: [line("gorro", 1000)],
          shipping_methods: [
            { id: "envio", subtotal: 200, original_total: 200 },
          ],
        })

        expect(off).toEqual({ gorro: { BIENVENIDA10: 100 } })
        expect(actions).toContainEqual(
          expect.objectContaining({
            action: "addShippingMethodAdjustment",
            code: "ENVIOGRATIS",
            amount: 200,
          })
        )
      })
    })
  },
})
