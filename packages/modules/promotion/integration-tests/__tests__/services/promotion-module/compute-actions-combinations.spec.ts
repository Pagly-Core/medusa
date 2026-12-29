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

      const on = (...ids: string[]) => [
        {
          attribute: "items.product.id",
          operator: "in",
          values: ids.map((id) => `prod_${id}`),
        },
      ]

      const buyGet = (
        code: string,
        value: number,
        [buy, get]: [string[], string[]],
        { method = {}, ...rest }: Record<string, any> = {}
      ) =>
        create(code, value, {
          type: PromotionType.BUYGET,
          method: {
            allocation: "each",
            max_quantity: 1,
            buy_rules_min_quantity: 1,
            apply_to_quantity: 1,
            buy_rules: on(...buy),
            target_rules: on(...get),
            ...method,
          },
          ...rest,
        })

      it("moves a discount on one unit to a product no other discount won", async () => {
        await create("AUTO30", 30, {
          is_automatic: true,
          method: { target_rules: on("medias") },
        })
        await create("UNA20", 20, {
          method: { allocation: "once", max_quantity: 1 },
        })

        // Alone it goes to the cheapest, the socks, where 30 % wins.
        const { off } = await compute(["UNA20"], {
          items: [line("medias", 10), line("gorro", 100)],
        })

        expect(off).toEqual({ medias: { AUTO30: 3 }, gorro: { UNA20: 20 } })
      })

      it("moves a buy X get Y to the other product it can give", async () => {
        await create("AUTO60", 60, {
          is_automatic: true,
          method: { target_rules: on("remera") },
        })
        await buyGet("LLEVA", 50, [["gorro"], ["remera", "medias"]])

        const { off } = await compute(["LLEVA"], {
          items: [
            line("gorro", 1000),
            line("remera", 1000),
            line("medias", 900),
          ],
        })

        expect(off).toEqual({ remera: { AUTO60: 600 }, medias: { LLEVA: 450 } })
      })

      it("leaves a product to the next discount when the one that won it runs out of units bought", async () => {
        await buyGet("REMERA50", 50, [["gorro"], ["remera"]], {
          is_automatic: true,
        })
        await buyGet("MEDIAS40", 40, [["gorro"], ["medias"]])
        await create("AUTO10", 10, { is_automatic: true })

        const { off, actions } = await compute(["MEDIAS40"], {
          items: [
            line("gorro", 1000),
            line("remera", 1000),
            line("medias", 500),
          ],
        })

        // One hat bought pays for one of the two.
        expect(off).toEqual({
          gorro: { AUTO10: 100 },
          remera: { REMERA50: 500 },
          medias: { AUTO10: 50 },
        })
        expect(actions).toContainEqual({
          action: "promotionNotCombined",
          code: "MEDIAS40",
        })
      })

      it("holds no units of a product another buy X get Y won", async () => {
        await buyGet("DOS60", 60, [["gorro"], ["remera", "medias"]], {
          method: { max_quantity: 2, apply_to_quantity: 2 },
        })
        await buyGet("TRES50", 50, [["taza"], ["remera"]], {
          method: { max_quantity: 3, apply_to_quantity: 3 },
        })

        const { off } = await compute(["DOS60", "TRES50"], {
          items: [
            line("gorro", 10),
            line("taza", 10),
            line("remera", 300, { quantity: 3 }),
            line("medias", 200),
          ],
        })

        expect(off.remera).toEqual({ TRES50: 150 })
      })

      it("counts a buy X get Y's budget only on what it gives", async () => {
        await create("AUTO80", 80, {
          is_automatic: true,
          method: { target_rules: on("remera") },
        })
        await buyGet("LLEVA", 50, [["gorro"], ["remera", "medias"]], {
          method: {
            max_quantity: 2,
            apply_to_quantity: 1,
            currency_code: "uyu",
          },
          campaign: {
            name: "Tope",
            campaign_identifier: "tope",
            budget: {
              type: CampaignBudgetType.SPEND,
              limit: 600,
              currency_code: "uyu",
            },
          },
        })

        const { off } = await compute(["LLEVA"], {
          items: [
            line("gorro", 2000, { quantity: 2 }),
            line("remera", 1000),
            line("medias", 900),
          ],
        })

        expect(off).toEqual({ remera: { AUTO80: 800 }, medias: { LLEVA: 450 } })
      })

      it("takes a discount on few units to a product it only lost while its units were elsewhere", async () => {
        await create("DOS50", 50, {
          method: { allocation: "once", max_quantity: 2 },
        })
        await create("MEDIAS60", 60, {
          is_automatic: true,
          method: { target_rules: on("medias") },
        })
        await create("REMERA30", 30, {
          is_automatic: true,
          method: { target_rules: on("remera") },
        })

        const { off } = await compute(["DOS50"], {
          items: [line("medias", 100), line("remera", 2000, { quantity: 2 })],
        })

        expect(off).toEqual({
          medias: { MEDIAS60: 60 },
          remera: { DOS50: 1000 },
        })
      })

      it("refuses a budget only for the products a discount keeps", async () => {
        await create("AUTO20", 20, {
          is_automatic: true,
          method: { currency_code: "uyu" },
          campaign: {
            name: "Tope",
            campaign_identifier: "tope",
            budget: {
              type: CampaignBudgetType.SPEND,
              limit: 250,
              currency_code: "uyu",
            },
          },
        })
        await create("GORRO60", 60, {
          is_automatic: true,
          method: { target_rules: on("gorro") },
        })
        await create("UNA50", 50, {
          method: { allocation: "once", max_quantity: 1 },
        })

        const { off } = await compute(["UNA50"], {
          items: [line("gorro", 100), line("remera", 1000), line("taza", 1000)],
        })

        expect(off).toEqual({
          gorro: { GORRO60: 60 },
          remera: { UNA50: 500 },
          taza: { AUTO20: 200 },
        })
      })

      it("gives a product back to the discount that lost it when its winner gives nothing there", async () => {
        const all = ["gorro", "medias", "remera"]
        await buyGet("LLEVA50", 50, [all, all], {
          method: { max_quantity: 2, apply_to_quantity: 1 },
        })
        await create("GORRO20", 20, {
          is_automatic: true,
          method: {
            allocation: "once",
            max_quantity: 1,
            target_rules: on("gorro"),
          },
        })

        const { off } = await compute(["LLEVA50"], {
          items: [
            line("gorro", 180, { quantity: 2 }),
            line("medias", 33, { quantity: 3 }),
            line("remera", 546, { quantity: 3 }),
          ],
        })

        expect(off).toEqual({
          gorro: { GORRO20: 18 },
          remera: { LLEVA50: 182 },
        })
      })

      it("leaves a product to the discount that gives more once another buy X get Y took its units", async () => {
        await buyGet("GORRO60", 60, [["remera"], ["gorro"]])
        await buyGet("REMERA50", 50, [["gorro", "remera"], ["remera"]], {
          method: { max_quantity: 2, apply_to_quantity: 1 },
        })
        await create("CODIGO30", 30)

        const { off } = await compute(["GORRO60", "REMERA50", "CODIGO30"], {
          items: [line("gorro", 600), line("remera", 3000, { quantity: 3 })],
        })

        expect(off).toEqual({
          gorro: { GORRO60: 360 },
          remera: { CODIGO30: 900 },
        })
      })

      it("gives a product back to a discount on few units when all its units are free again", async () => {
        const once = (code: string, value: number, max: number, ids: string[]) =>
          create(code, value, {
            is_automatic: true,
            method: {
              allocation: "once",
              max_quantity: max,
              target_rules: on(...ids),
            },
          })
        await once("UNA80", 80, 1, ["medias", "gorro"])
        await once("DOS70", 70, 2, ["remera", "gorro"])
        await create("CODIGO50", 50)

        const { off } = await compute(["CODIGO50"], {
          items: [
            line("medias", 1500, { quantity: 3 }),
            line("remera", 3000, { quantity: 2 }),
            line("gorro", 700),
          ],
        })

        expect(off).toEqual({
          medias: { CODIGO50: 750 },
          remera: { DOS70: 2100 },
          gorro: { UNA80: 560 },
        })
      })

      it("weighs a discount on few units by what is left to discount after another", async () => {
        const both = { combines_with: ["code", "automatic"] }
        await create("TODO50", 50, { is_automatic: true, ...both })
        await create("UNA50", 50, {
          method: { allocation: "each", max_quantity: 1 },
          ...both,
        })
        await create("SOLA70", 70, { is_automatic: true })

        // 50% leaves $ 1.000 of the $ 2.000, and half of one $ 1.000 unit is $ 500:
        // $ 1.500 together, more than the $ 1.400 of the 70%.
        const { off } = await compute(["UNA50"], {
          items: [line("remera", 2000, { quantity: 2 })],
        })

        expect(off).toEqual({ remera: { TODO50: 1000, UNA50: 500 } })
      })

      it("keeps a code on a product no other discount wants after sharing the rest out again", async () => {
        const all = ["gorro", "medias", "remera"]
        await buyGet("AUTO60", 60, [all, all], {
          is_automatic: true,
          method: { max_quantity: 2, apply_to_quantity: 1 },
        })
        await buyGet("CODIGO60", 60, [all, ["gorro", "medias"]])

        const { off } = await compute(["CODIGO60"], {
          items: [
            line("gorro", 200),
            line("medias", 800, { quantity: 2 }),
            line("remera", 1500, { quantity: 3 }),
          ],
        })

        expect(off).toEqual({
          remera: { AUTO60: 600 },
          gorro: { CODIGO60: 120 },
        })
      })

      it("leaves a product to two discounts that add up to more than its winner gave", async () => {
        const both = { combines_with: ["code", "automatic"] }
        await buyGet("GORRO60", 60, [["remera"], ["gorro"]])
        await buyGet("REMERA50", 50, [["gorro", "remera"], ["remera"]], {
          method: { max_quantity: 2, apply_to_quantity: 1 },
        })
        await create("AUTO10", 10, {
          is_automatic: true,
          method: { target_rules: on("remera") },
          ...both,
        })
        await create("CODIGO10", 10, {
          method: { target_rules: on("remera") },
          ...both,
        })

        const { off } = await compute(["GORRO60", "REMERA50", "CODIGO10"], {
          items: [line("gorro", 600), line("remera", 3000, { quantity: 3 })],
        })

        expect(off).toEqual({
          gorro: { GORRO60: 360 },
          remera: { AUTO10: 300, CODIGO10: 270 },
        })
      })

      it("finds the bigger discount in a cart with many other products", async () => {
        const more = [...Array(25)].map((_, i) => `otra${i}`)
        const once = (code: string, value: number, max: number, ids: string[]) =>
          create(code, value, {
            is_automatic: true,
            method: {
              allocation: "once",
              max_quantity: max,
              target_rules: on(...ids, ...more),
            },
          })
        await once("UNA80", 80, 1, ["medias", "gorro"])
        await once("DOS70", 70, 2, ["remera", "gorro"])
        await create("CODIGO50", 50)

        const { off } = await compute(["CODIGO50"], {
          items: [
            line("medias", 1500, { quantity: 3 }),
            line("remera", 3000, { quantity: 2 }),
            line("gorro", 700),
            ...more.map((id, i) => line(id, 500 + i * 5, { quantity: 5 })),
          ],
        })

        expect(off.remera).toEqual({ DOS70: 2100 })
        expect(off.gorro).toEqual({ UNA80: 560 })
      })

      it("weighs a bank promotion under its cap by what the others left", async () => {
        const both = { combines_with: ["code", "bank"] }
        await create("BANCO20", 20, {
          type: PromotionType.BANK,
          metadata: { bank_max_amount: 500, bank_currency_code: "uyu" },
          ...both,
        })
        await create("CODIGO50", 50, both)
        await create("AUTO65", 65, { is_automatic: true })

        const { off } = await compute(["BANCO20", "CODIGO50"], {
          items: [line("remera", 1000)],
        })

        expect(off).toEqual({ remera: { AUTO65: 650 } })
      })

      it("gives a percentage back the product a buy X get Y left", async () => {
        const some = ["medias", "remera", "taza"]
        await buyGet("CODIGO2X1", 100, [["taza"], ["remera"]], {
          method: { max_quantity: 2, apply_to_quantity: 1 },
        })
        await buyGet("DOSPORUNO", 100, [some, ["gorro", ...some]], {
          is_automatic: true,
          combines_with: ["code"],
          method: { max_quantity: 2, apply_to_quantity: 1 },
        })
        await create("CODIGO60", 60, {
          combines_with: ["automatic"],
          method: { target_rules: on("gorro", "medias", "taza") },
        })

        const { off } = await compute(["CODIGO2X1", "CODIGO60"], {
          items: [
            line("gorro", 1200),
            line("medias", 1710),
            line("remera", 520),
            line("taza", 2260, { quantity: 2 }),
          ],
        })

        expect(off.gorro).toEqual({ CODIGO60: 720 })
      })

      it("picks the same one of two equal discounts every time", async () => {
        const alone = { is_automatic: true, combines_with: [] }
        await create("B10", 10, alone)
        await create("A10", 10, alone)

        const { off } = await compute([], { items: [line("remera", 1000)] })

        expect(off).toEqual({ remera: { A10: 100 } })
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
