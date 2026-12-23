import { IPromotionModuleService } from "@medusajs/framework/types"
import { CampaignBudgetType, Modules } from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner, SuiteOptions } from "@medusajs/test-utils"
import { createCampaigns } from "../../../__fixtures__/campaigns"
import { createDefaultPromotion } from "../../../__fixtures__/promotion"

jest.setTimeout(60000)

moduleIntegrationTestRunner({
  moduleName: Modules.PROMOTION,
  testSuite: ({
    MikroOrmWrapper,
    service,
  }: SuiteOptions<IPromotionModuleService>) => {
    describe("Promotion Service: campaign usage", () => {
      beforeEach(async () => {
        await createCampaigns(MikroOrmWrapper.forkManager())
      })

      describe("revertUsage", () => {
        it("should revert usage for type spend", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})
          const createdPromotion2 = await createDefaultPromotion(service, {
            code: "PROMO_2",
            campaign_id: createdPromotion.campaign?.id,
          })
          const createdPromotion3 = await createDefaultPromotion(service, {
            code: "PROMO_3",
            campaign_id: createdPromotion.campaign?.id,
          })

          await service.registerUsage([
            { amount: 200, code: createdPromotion.code! },
            { amount: 100, code: createdPromotion.code! },
          ])

          await service.registerUsage([
            { amount: 100, code: createdPromotion2.code! },
            { amount: 200, code: createdPromotion2.code! },
          ])

          await service.registerUsage([
            { amount: 50, code: createdPromotion3.code! },
            { amount: 250, code: createdPromotion3.code! },
          ])

          await service.revertUsage([
            { amount: 200, code: createdPromotion.code! },
            { amount: 100, code: createdPromotion.code! },
          ])

          await service.revertUsage([
            { amount: 50, code: createdPromotion3.code! },
            { amount: 250, code: createdPromotion3.code! },
          ])

          const campaign = await service.retrieveCampaign(
            createdPromotion.campaign?.id!,
            { relations: ["budget"] }
          )

          expect(campaign.budget).toEqual(
            expect.objectContaining({
              type: "spend",
              limit: 1000,
              used: 300,
            })
          )
        })

        it("should revert usage for type usage", async () => {
          const campaignId = "campaign-id-2"
          const createdPromotion = await createDefaultPromotion(service, {
            code: "PROMO_1",
            campaign_id: campaignId,
          })
          const createdPromotion2 = await createDefaultPromotion(service, {
            code: "PROMO_2",
            campaign_id: campaignId,
          })
          const createdPromotion3 = await createDefaultPromotion(service, {
            code: "PROMO_3",
            campaign_id: campaignId,
          })

          await service.registerUsage([
            { amount: 200, code: createdPromotion.code! },
            { amount: 500, code: createdPromotion.code! },
          ])

          await service.registerUsage([
            { amount: 200, code: createdPromotion2.code! },
            { amount: 500, code: createdPromotion3.code! },
          ])

          await service.revertUsage([
            { amount: 200, code: createdPromotion.code! },
            { amount: 500, code: createdPromotion.code! },
          ])

          await service.revertUsage([
            { amount: 200, code: createdPromotion2.code! },
            { amount: 500, code: createdPromotion3.code! },
          ])

          const campaign = await service.retrieveCampaign(campaignId, {
            relations: ["budget"],
          })

          expect(campaign.budget).toEqual(
            expect.objectContaining({
              type: "usage",
              limit: 1000,
              used: 0,
            })
          )
        })

        it("should give back the use of a promotion that was switched off since", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})
          const usage = [{ amount: 200, code: createdPromotion.code! }]
          const context = { customer_id: null, customer_email: null }
          await service.registerUsage(usage, context)
          await service.updatePromotions({
            id: createdPromotion.id,
            status: "inactive",
          })

          await service.revertUsage(usage, context)

          const campaign = await service.retrieveCampaign("campaign-id-1", {
            relations: ["budget"],
          })
          expect(campaign.budget!.used).toEqual(0)
        })

        describe("at the same time as registerUsage", () => {
          const ROUNDS = 12
          const context = { customer_email: "buyer@test.com", customer_id: null }

          it.each([
            [CampaignBudgetType.SPEND, 300],
            [CampaignBudgetType.USAGE, 3],
            [CampaignBudgetType.USE_BY_ATTRIBUTE, 3],
            [CampaignBudgetType.SPEND_BY_ATTRIBUTE, 300],
          ])(
            "should count every use and every one given back, with a limit and a %s budget",
            async (type, used) => {
              const byAttribute = [
                CampaignBudgetType.USE_BY_ATTRIBUTE as string,
                CampaignBudgetType.SPEND_BY_ATTRIBUTE as string,
              ].includes(type)
              const [campaign] = await service.createCampaigns([
                {
                  name: "at once",
                  campaign_identifier: "at-once",
                  budget: {
                    type,
                    limit: 100000,
                    currency_code: "USD",
                    ...(byAttribute ? { attribute: "customer_email" } : {}),
                  } as any,
                },
              ])
              const promotion = await createDefaultPromotion(service, {
                campaign_id: campaign.id,
                limit: 1000,
              })
              const usage = [{ amount: 100, code: promotion.code! }]
              const three = (run: () => Promise<void>) =>
                Array.from({ length: 3 }, run)
              const register = () => service.registerUsage(usage, context)
              for (const _ of [1, 2, 3]) {
                await register()
              }

              // Each round gives back three uses and records three more.
              const seen: unknown[] = []
              for (let round = 0; round < ROUNDS; round++) {
                await Promise.all([
                  ...three(register),
                  ...three(() => service.revertUsage(usage, context)),
                ])
                const { budget } = await service.retrieveCampaign(campaign.id, {
                  relations: ["budget", "budget.usages"],
                })
                seen.push([
                  (await service.retrievePromotion(promotion.id)).used,
                  budget!.used,
                  ...(byAttribute ? budget!.usages!.map((u) => u.used) : []),
                ])
              }

              expect(seen).toEqual(
                seen.map(() => [3, used, ...(byAttribute ? [used] : [])])
              )
            }
          )

          it("should not deadlock when they use the same promotions in different orders", async () => {
            const codes: string[] = []
            for (const [code, campaign_id] of [
              ["PROMO_A", "campaign-id-1"],
              ["PROMO_B", "campaign-id-2"],
            ]) {
              await createDefaultPromotion(service, {
                code,
                campaign_id,
                limit: 1000,
              })
              codes.push(code)
            }
            const usage = codes.map((code) => ({ amount: 1, code }))
            const reversed = [...usage].reverse()
            await service.registerUsage(usage, context)
            await service.registerUsage(usage, context)

            const outcomes: string[] = []
            for (let round = 0; round < ROUNDS; round++) {
              outcomes.push(
                ...(await Promise.all(
                  [
                    service.registerUsage(usage, context),
                    service.revertUsage(reversed, context),
                    service.registerUsage(reversed, context),
                    service.revertUsage(usage, context),
                  ].map((call) =>
                    call.then(
                      () => "ok",
                      (e) => e.message
                    )
                  )
                ))
              )
            }

            expect(outcomes).toEqual(outcomes.map(() => "ok"))
          })
        })

        it("should not throw an error when compute action with code does not exist", async () => {
          const response = await service
            .revertUsage([{ amount: 200, code: "DOESNOTEXIST" }])
            .catch((e) => e)

          expect(response).toEqual(undefined)
        })
      })
    })
  },
})
