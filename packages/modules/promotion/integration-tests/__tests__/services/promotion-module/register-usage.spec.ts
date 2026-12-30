import { IPromotionModuleService } from "@medusajs/framework/types"
import {
  CampaignBudgetType,
  Modules,
  PromotionStatus,
} from "@medusajs/framework/utils"
import { moduleIntegrationTestRunner, SuiteOptions } from "@medusajs/test-utils"
import { createCampaigns } from "../../../__fixtures__/campaigns"
import { createDefaultPromotion } from "../../../__fixtures__/promotion"

jest.setTimeout(30000)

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

      describe("registerUsage", () => {
        it("should register usage for type spend", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.registerUsage(
            [
              {
                amount: 200,
                code: createdPromotion.code!,
              },
              {
                amount: 500,
                code: createdPromotion.code!,
              },
            ],
            { customer_email: null, customer_id: null }
          )

          const campaign = await service.retrieveCampaign("campaign-id-1", {
            relations: ["budget"],
          })

          expect(campaign.budget).toEqual(
            expect.objectContaining({
              type: "spend",
              limit: 1000,
              used: 700,
            })
          )
        })

        it("should not allow concurrent registrations to exceed a spend budget", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.updateCampaigns({
            id: "campaign-id-1",
            budget: { used: 900, limit: 1000 },
          })

          // Two concurrent +100 registrations: each sees used=900 and passes the
          // 1000 limit in isolation, but together they would spend 1100.
          const outcomes = await Promise.all([
            service
              .registerUsage(
                [{ amount: 100, code: createdPromotion.code! }],
                { customer_email: null, customer_id: null }
              )
              .then(() => "ok", () => "threw"),
            service
              .registerUsage(
                [{ amount: 100, code: createdPromotion.code! }],
                { customer_email: null, customer_id: null }
              )
              .then(() => "ok", () => "threw"),
          ])

          // Budget had room for a single +100; the other registration must be rejected.
          expect(outcomes.filter((o) => o === "threw")).toHaveLength(1)

          const campaign = await service.retrieveCampaign("campaign-id-1", {
            relations: ["budget"],
          })
          expect(campaign.budget!.used).toBeLessThanOrEqual(1000)
        })

        it("should not allow concurrent per-attribute registrations to exceed the limit", async () => {
          const [createdCampaign] = await service.createCampaigns([
            {
              name: "attr-concurrency",
              campaign_identifier: "attr-concurrency",
              budget: {
                type: CampaignBudgetType.USE_BY_ATTRIBUTE,
                attribute: "customer_id",
                limit: 2,
              },
            },
          ])

          const createdPromotion = await createDefaultPromotion(service, {
            campaign_id: createdCampaign.id,
          })

          // Prime the per-customer usage row (used=1) so the concurrent calls take
          // the UPDATE branch; the INSERT branch is already serialized by a unique
          // index on (attribute_value, budget_id).
          await service.registerUsage(
            [{ amount: 1, code: createdPromotion.code! }],
            { customer_id: "customer-id-1", customer_email: "c1@email.com" }
          )

          // Two concurrent uses for the same customer: each reads used=1 and passes
          // the limit of 2 in isolation, but together they would reach 3.
          const outcomes = await Promise.all([
            service
              .registerUsage(
                [{ amount: 1, code: createdPromotion.code! }],
                { customer_id: "customer-id-1", customer_email: "c1@email.com" }
              )
              .then(() => "ok", () => "threw"),
            service
              .registerUsage(
                [{ amount: 1, code: createdPromotion.code! }],
                { customer_id: "customer-id-1", customer_email: "c1@email.com" }
              )
              .then(() => "ok", () => "threw"),
          ])

          expect(outcomes.filter((o) => o === "threw")).toHaveLength(1)

          const campaign = await service.retrieveCampaign(createdCampaign.id, {
            relations: ["budget", "budget.usages"],
          })
          const usage = campaign.budget!.usages!.find(
            (u) => u.attribute_value === "customer-id-1"
          )
          expect(usage!.used).toBeLessThanOrEqual(2)
        })

        it("should not deadlock when concurrent registrations lock overlapping promotions in different orders", async () => {
          // Two promotions with a numeric usage limit (so both `promotion` rows
          // are locked) applied by two concurrent registrations in opposite
          // order. Locking the rows in a stable id order (orderBy("id")) is what
          // keeps this deadlock-free: without it each transaction could hold one
          // row and wait on the other. Limits are ample so neither guard rejects,
          // so the only way a call fails here is a deadlock.
          const promotionA = await createDefaultPromotion(service, {
            code: "PROMO_A",
            limit: 100,
            campaign_id: "campaign-id-1",
          })
          const promotionB = await createDefaultPromotion(service, {
            code: "PROMO_B",
            limit: 100,
            campaign_id: "campaign-id-1",
          })

          const outcomes = await Promise.all([
            service
              .registerUsage(
                [
                  { amount: 1, code: promotionA.code! },
                  { amount: 1, code: promotionB.code! },
                ],
                { customer_email: null, customer_id: null }
              )
              .then(() => "ok", (e) => e.message),
            service
              .registerUsage(
                [
                  { amount: 1, code: promotionB.code! },
                  { amount: 1, code: promotionA.code! },
                ],
                { customer_email: null, customer_id: null }
              )
              .then(() => "ok", (e) => e.message),
          ])

          expect(outcomes).toEqual(["ok", "ok"])
        })

        it("should register usage for type usage", async () => {
          const createdPromotion = await createDefaultPromotion(service, {
            campaign_id: "campaign-id-2",
          })

          await service.registerUsage(
            [
              {
                amount: 200,
                code: createdPromotion.code!,
              },
              {
                amount: 500,
                code: createdPromotion.code!,
              },
            ],
            { customer_email: null, customer_id: null }
          )

          const campaign = await service.retrieveCampaign("campaign-id-2", {
            relations: ["budget"],
          })

          expect(campaign.budget).toEqual(
            expect.objectContaining({
              type: "usage",
              limit: 1000,
              used: 1,
            })
          )
        })

        it("should not throw an error when compute action with code does not exist", async () => {
          const response = await service
            .registerUsage(
              [
                {
                  amount: 200,
                  code: "DOESNOTEXIST",
                },
              ],
              { customer_email: null, customer_id: null }
            )
            .catch((e) => e)

          expect(response).toEqual(undefined)
        })

        it("should throw and not register usage when the promotion is not active", async () => {
          const createdPromotion = await createDefaultPromotion(service, {
            limit: 1,
          })

          await service.updatePromotions({
            id: createdPromotion.id,
            status: PromotionStatus.INACTIVE,
          })

          const error = await service
            .registerUsage([{ amount: 200, code: createdPromotion.code! }], {
              customer_email: null,
              customer_id: null,
            })
            .catch((e) => e)

          expect(error.type).toEqual("not_allowed")
          expect(error.message).toEqual(
            `Promotion ${createdPromotion.code} is not active.`
          )

          const [promotion, campaign] = await Promise.all([
            service.retrievePromotion(createdPromotion.id),
            service.retrieveCampaign("campaign-id-1", {
              relations: ["budget"],
            }),
          ])

          expect(promotion.used).toEqual(0)
          expect(campaign.budget).toEqual(
            expect.objectContaining({ used: 0 })
          )
        })

        it("should throw when the promotion's campaign has ended", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.updateCampaigns({
            id: "campaign-id-1",
            ends_at: new Date(Date.now() - 1000),
          })

          const error = await service
            .registerUsage([{ amount: 200, code: createdPromotion.code! }], {
              customer_email: null,
              customer_id: null,
            })
            .catch((e) => e)

          expect(error.type).toEqual("not_allowed")
          expect(error.message).toEqual(
            `Promotion ${createdPromotion.code} is not active.`
          )
        })

        it("should throw when the promotion has been deleted", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.softDeletePromotions([createdPromotion.id])

          const error = await service
            .registerUsage([{ amount: 200, code: createdPromotion.code! }], {
              customer_email: null,
              customer_id: null,
            })
            .catch((e) => e)

          expect(error.type).toEqual("not_allowed")
          expect(error.message).toEqual(
            `Promotion ${createdPromotion.code} is not active.`
          )
        })

        it("should throw if limit is exceeded for type usage", async () => {
          const createdPromotion = await createDefaultPromotion(service, {
            campaign_id: "campaign-id-2",
          })

          await service.updateCampaigns({
            id: "campaign-id-2",
            budget: { used: 1000, limit: 1000 },
          })

          const error = await service
            .registerUsage(
              [
                {
                  amount: 200,
                  code: createdPromotion.code!,
                },
                {
                  amount: 500,
                  code: createdPromotion.code!,
                },
              ],
              { customer_email: null, customer_id: null }
            )
            .catch((e) => e)

          expect(error).toEqual(
            expect.objectContaining({
              type: "not_allowed",
              message: "Promotion usage exceeds the budget limit.",
            })
          )

          const [campaign] = await service.listCampaigns(
            {
              id: ["campaign-id-2"],
            },
            {
              relations: ["budget"],
            }
          )

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                limit: 1000,
                used: 1000,
              }),
            })
          )
        })

        it("should throw if limit is exceeded for type spend", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.updateCampaigns({
            id: "campaign-id-1",
            budget: { used: 900, limit: 1000 },
          })

          const error = await service
            .registerUsage(
              [
                {
                  amount: 50,
                  code: createdPromotion.code!,
                },
                {
                  amount: 100,
                  code: createdPromotion.code!,
                },
              ],
              { customer_email: null, customer_id: null }
            )
            .catch((e) => e)

          expect(error).toEqual(
            expect.objectContaining({
              type: "not_allowed",
              message: "Promotion usage exceeds the budget limit.",
            })
          )

          const campaign = await service.retrieveCampaign("campaign-id-1", {
            relations: ["budget"],
          })

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                used: 900,
                limit: 1000,
              }),
            })
          )
        })

        it("should throw if limit is exceeded for type spend (one amount exceeds the limit)", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.updateCampaigns({
            id: "campaign-id-1",
            budget: { used: 900, limit: 1000 },
          })

          const error = await service
            .registerUsage(
              [
                {
                  amount: 75,
                  code: createdPromotion.code!,
                },
                {
                  amount: 75,
                  code: createdPromotion.code!,
                },
              ],
              { customer_email: null, customer_id: null }
            )
            .catch((e) => e)

          expect(error).toEqual(
            expect.objectContaining({
              type: "not_allowed",
              message: "Promotion usage exceeds the budget limit.",
            })
          )

          const [campaign] = await service.listCampaigns(
            {
              id: ["campaign-id-1"],
            },
            {
              relations: ["budget"],
            }
          )

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                limit: 1000,
                used: 900,
              }),
            })
          )
        })

        it("should not throw if the spent amount exactly matches the limit", async () => {
          const createdPromotion = await createDefaultPromotion(service, {})

          await service.updateCampaigns({
            id: "campaign-id-1",
            budget: { used: 900, limit: 1000 },
          })

          await service.registerUsage(
            [
              {
                amount: 50,
                code: createdPromotion.code!,
              },
              {
                amount: 50,
                code: createdPromotion.code!,
              },
            ],
            { customer_email: null, customer_id: null }
          )

          const campaign = await service.retrieveCampaign("campaign-id-1", {
            relations: ["budget"],
          })

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                limit: 1000,
                used: 1000,
              }),
            })
          )
        })

        it("should requister usage for attribute budget successfully and revert it successfully", async () => {
          const [createdCampaign] = await service.createCampaigns([
            {
              name: "test",
              campaign_identifier: "test",
              budget: {
                type: CampaignBudgetType.USE_BY_ATTRIBUTE,
                attribute: "customer_id",
                limit: 5,
              },
            },
          ])

          const createdPromotion = await createDefaultPromotion(service, {
            campaign_id: createdCampaign.id,
          })

          await service.registerUsage(
            [{ amount: 1, code: createdPromotion.code! }],
            {
              customer_id: "customer-id-1",
              customer_email: "customer1@email.com",
            }
          )

          await service.registerUsage(
            [{ amount: 1, code: createdPromotion.code! }],
            {
              customer_id: "customer-id-2",
              customer_email: "customer2@email.com",
            }
          )

          await service.registerUsage(
            [{ amount: 1, code: createdPromotion.code! }],
            {
              customer_id: "customer-id-1",
              customer_email: "customer1@email.com",
            }
          )

          let campaign = await service.retrieveCampaign(createdCampaign.id, {
            relations: ["budget", "budget.usages"],
          })

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                used: 3, // used 3 times overall
                usages: expect.arrayContaining([
                  expect.objectContaining({
                    attribute_value: "customer-id-1",
                    used: 2,
                  }),
                  expect.objectContaining({
                    attribute_value: "customer-id-2",
                    used: 1,
                  }),
                ]),
              }),
            })
          )

          await service.revertUsage(
            [{ amount: 1, code: createdPromotion.code! }],
            {
              customer_id: "customer-id-1",
              customer_email: "customer1@email.com",
            }
          )

          campaign = await service.retrieveCampaign(createdCampaign.id, {
            relations: ["budget", "budget.usages"],
          })

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                used: 2,
                usages: expect.arrayContaining([
                  expect.objectContaining({
                    attribute_value: "customer-id-1",
                    used: 1,
                  }),
                  expect.objectContaining({
                    attribute_value: "customer-id-2",
                    used: 1,
                  }),
                ]),
              }),
            })
          )

          await service.revertUsage(
            [{ amount: 1, code: createdPromotion.code! }],
            {
              customer_id: "customer-id-2",
              customer_email: "customer2@email.com",
            }
          )

          campaign = await service.retrieveCampaign(createdCampaign.id, {
            relations: ["budget", "budget.usages"],
          })

          expect(campaign.budget!.usages!).toHaveLength(1)

          expect(campaign).toEqual(
            expect.objectContaining({
              budget: expect.objectContaining({
                used: 1,
                usages: expect.arrayContaining([
                  expect.objectContaining({
                    attribute_value: "customer-id-1",
                    used: 1,
                  }),
                ]),
              }),
            })
          )
        })

        // Pagly: spend_by_attribute tracks the discounted amount per attribute value.
        it("should register and revert spend per attribute value for type spend_by_attribute", async () => {
          const [createdCampaign] = await service.createCampaigns([
            {
              name: "per customer spend",
              campaign_identifier: "per-customer-spend",
              budget: {
                type: CampaignBudgetType.SPEND_BY_ATTRIBUTE,
                attribute: "customer_email",
                currency_code: "usd",
                limit: 1000,
              },
            },
          ])

          const createdPromotion = await createDefaultPromotion(service, {
            campaign_id: createdCampaign.id,
          })

          const buyer = { customer_id: null, customer_email: "buyer@test.com" }
          const other = { customer_id: null, customer_email: "other@test.com" }

          // One order with two adjustments of the same promotion.
          await service.registerUsage(
            [
              { amount: 300, code: createdPromotion.code! },
              { amount: 300, code: createdPromotion.code! },
            ],
            buyer
          )
          await service.registerUsage(
            [{ amount: 800, code: createdPromotion.code! }],
            other
          )

          let campaign = await service.retrieveCampaign(createdCampaign.id, {
            relations: ["budget", "budget.usages"],
          })

          expect(campaign.budget).toEqual(
            expect.objectContaining({
              used: 1400,
              usages: expect.arrayContaining([
                expect.objectContaining({
                  attribute_value: "buyer@test.com",
                  used: 600,
                }),
                expect.objectContaining({
                  attribute_value: "other@test.com",
                  used: 800,
                }),
              ]),
            })
          )

          // 600 + 500 passes the buyer's 1000 cap.
          await expect(
            service.registerUsage(
              [{ amount: 500, code: createdPromotion.code! }],
              buyer
            )
          ).rejects.toThrow("Promotion usage exceeds the budget limit.")

          // A first spend over the cap fails too.
          await expect(
            service.registerUsage(
              [{ amount: 1200, code: createdPromotion.code! }],
              { customer_id: null, customer_email: "new@test.com" }
            )
          ).rejects.toThrow("Promotion usage exceeds the budget limit.")

          await service.revertUsage(
            [{ amount: 300, code: createdPromotion.code! }],
            buyer
          )
          await service.revertUsage(
            [{ amount: 800, code: createdPromotion.code! }],
            other
          )

          campaign = await service.retrieveCampaign(createdCampaign.id, {
            relations: ["budget", "budget.usages"],
          })

          expect(campaign.budget!.used).toEqual(300)
          expect(campaign.budget!.usages).toEqual([
            expect.objectContaining({
              attribute_value: "buyer@test.com",
              used: 300,
            }),
          ])

          // The reverted spend is available to the buyer again.
          await service.registerUsage(
            [{ amount: 700, code: createdPromotion.code! }],
            buyer
          )
        })
      })

      describe("registerAgreedUsage", () => {
        const context = { customer_email: "buyer@test.com", customer_id: null }

        it("should refuse a use over the promotion's limit, naming the promotion", async () => {
          const promotion = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 1,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]
          await service.registerAgreedUsage(actions, context)

          await expect(
            service.registerAgreedUsage(actions, context)
          ).rejects.toThrow(`Promotion ${promotion.code} has no uses left.`)
          expect((await service.retrievePromotion(promotion.id)).used).toEqual(
            1
          )
        })

        it("should record a use of a promotion that is no longer active, and skip a deleted one", async () => {
          const promotion = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 2,
            status: PromotionStatus.INACTIVE,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]

          await service.registerAgreedUsage(actions, context)
          expect((await service.retrievePromotion(promotion.id)).used).toEqual(
            1
          )

          await service.deletePromotions([promotion.id])
          await service.registerAgreedUsage(actions, context)
        })

        it("should let one of an agreed and a cart's use through when they take the last one at once", async () => {
          const promotion = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 1,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]

          const done = await Promise.allSettled([
            service.registerAgreedUsage(actions, context),
            service.registerUsage(actions, context),
          ])

          expect(done.map(({ status }) => status).sort()).toEqual([
            "fulfilled",
            "rejected",
          ])
          expect((await service.retrievePromotion(promotion.id)).used).toEqual(
            1
          )
        })
      })

      it("should count an email as one person however it is written, and give the use back the same way", async () => {
        const [campaign] = await service.createCampaigns([
          {
            name: "once",
            campaign_identifier: "once-per-email",
            budget: {
              type: CampaignBudgetType.USE_BY_ATTRIBUTE,
              attribute: "customer_email",
              limit: 1,
            },
          },
        ])
        const promotion = await createDefaultPromotion(service, {
          campaign_id: campaign.id,
        } as any)
        const actions = [{ amount: 100, code: promotion.code! }]
        const as = (customer_email: string) => ({
          customer_email,
          customer_id: null,
        })
        await service.registerUsage(actions, as("Buyer@Test.com"))

        await expect(
          service.registerUsage(actions, as("buyer@test.com"))
        ).rejects.toThrow("Promotion usage exceeds the budget limit.")

        await service.revertUsage(actions, as("BUYER@test.com"))
        await service.registerUsage(actions, as("buyer@test.com"))
      })

      describe("registerPaidUsage", () => {
        const context = { customer_email: "buyer@test.com", customer_id: null }
        const budget = async (id = "campaign-id-1") =>
          (
            await service.retrieveCampaign(id, {
              relations: ["budget", "budget.usages"],
            })
          ).budget!

        it("should record a use over the promotion's limit", async () => {
          const promotion = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 1,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]
          await service.registerUsage(actions, context)

          await service.registerPaidUsage(actions, context)

          expect((await service.retrievePromotion(promotion.id)).used).toEqual(
            2
          )
          await expect(service.registerUsage(actions, context)).rejects.toThrow(
            "Promotion usage exceeds the limit."
          )
        })

        it("should record a use over the campaign's spend and usage budgets", async () => {
          const spend = await createDefaultPromotion(service, {})
          const usage = await createDefaultPromotion(service, {
            code: "TEST_2",
            campaign_id: "campaign-id-2",
          })
          await service.updateCampaigns([
            { id: "campaign-id-1", budget: { used: 1000, limit: 1000 } },
            { id: "campaign-id-2", budget: { used: 1000, limit: 1000 } },
          ])

          await service.registerPaidUsage(
            [
              { amount: 300, code: spend.code! },
              { amount: 50, code: usage.code! },
            ],
            context
          )

          expect((await budget()).used).toEqual(1300)
          expect((await budget("campaign-id-2")).used).toEqual(1001)
        })

        it.each([
          [CampaignBudgetType.USE_BY_ATTRIBUTE, 1, 1, 2],
          [CampaignBudgetType.SPEND_BY_ATTRIBUTE, 100, 100, 200],
        ])(
          "should record a use over what the customer has left of a %s budget",
          async (type, limit, once, twice) => {
            const [campaign] = await service.createCampaigns([
              {
                name: "by attribute",
                campaign_identifier: "by-attribute",
                budget: {
                  type,
                  limit,
                  attribute: "customer_email",
                  currency_code: "USD",
                } as any,
              },
            ])
            const promotion = await createDefaultPromotion(service, {
              campaign_id: campaign.id,
            })
            const actions = [{ amount: 100, code: promotion.code! }]
            await service.registerUsage(actions, context)
            expect((await budget(campaign.id)).usages![0].used).toEqual(once)

            await service.registerPaidUsage(actions, context)

            expect((await budget(campaign.id)).usages).toEqual([
              expect.objectContaining({
                attribute_value: "buyer@test.com",
                used: twice,
              }),
            ])
          }
        )

        it("should record the use of a promotion that was switched off or whose campaign ended", async () => {
          const off = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 5,
          } as any)
          const ended = await createDefaultPromotion(service, { code: "ENDED" })
          await service.updatePromotions({
            id: off.id,
            status: PromotionStatus.INACTIVE,
          })
          await service.updateCampaigns({
            id: "campaign-id-1",
            ends_at: new Date("2020-01-01"),
          })

          await service.registerPaidUsage(
            [
              { amount: 100, code: off.code! },
              { amount: 200, code: ended.code! },
            ],
            context
          )

          expect((await service.retrievePromotion(off.id)).used).toEqual(1)
          expect((await budget()).used).toEqual(200)
        })

        it("should skip a deleted promotion and record the others", async () => {
          const deleted = await createDefaultPromotion(service, {
            campaign_id: null,
          } as any)
          const other = await createDefaultPromotion(service, {
            code: "OTHER",
            campaign_id: null,
            limit: 5,
          } as any)
          await service.deletePromotions([deleted.id])

          await service.registerPaidUsage(
            [
              { amount: 100, code: deleted.code! },
              { amount: 100, code: other.code! },
            ],
            context
          )

          expect((await service.retrievePromotion(other.id)).used).toEqual(1)
        })

        it("should count both of two registrations at once", async () => {
          const promotion = await createDefaultPromotion(service, {
            limit: 1,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]

          await Promise.all([
            service.registerPaidUsage(actions, context),
            service.registerPaidUsage(actions, context),
          ])

          expect((await service.retrievePromotion(promotion.id)).used).toEqual(
            2
          )
          expect((await budget()).used).toEqual(200)
        })

        it("should let one more in for the paid one only, when a paid and an unpaid cart take the last use at once", async () => {
          const promotion = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 1,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]

          const [paid, unpaid] = await Promise.all([
            service.registerPaidUsage(actions, context).then(() => "ok"),
            service.registerUsage(actions, context).then(
              () => "ok",
              (e) => e.message
            ),
          ])

          expect(paid).toEqual("ok")
          expect((await service.retrievePromotion(promotion.id)).used).toEqual(
            unpaid === "ok" ? 2 : 1
          )
        })

        it("should keep the limit editable once a paid cart went over it", async () => {
          const promotion = await createDefaultPromotion(service, {
            campaign_id: null,
            limit: 1,
          } as any)
          const actions = [{ amount: 100, code: promotion.code! }]
          await service.registerPaidUsage(actions, context)
          await service.registerPaidUsage(actions, context)

          // The admin sends the whole promotion, its limit included.
          await service.updatePromotions({
            id: promotion.id,
            limit: 1,
            status: PromotionStatus.INACTIVE,
          })
          await expect(
            service.updatePromotions({ id: promotion.id, limit: 0 })
          ).rejects.toThrow("cannot be less than current usage")
        })
      })
    })
  },
})
