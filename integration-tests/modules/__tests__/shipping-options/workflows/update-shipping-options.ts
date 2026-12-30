import {
  createShippingOptionsWorkflow,
  updateShippingOptionsWorkflow,
} from "@medusajs/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  FulfillmentSetDTO,
  FulfillmentWorkflow,
  IFulfillmentModuleService,
  IRegionModuleService,
  ServiceZoneDTO,
  ShippingProfileDTO,
  UpdateShippingOptionsWorkflowInput,
} from "@medusajs/types"
import {
  ContainerRegistrationKeys,
  Modules,
  RuleOperator,
  remoteQueryObjectFromString,
} from "@medusajs/utils"

jest.setTimeout(100000)

const env = {}
const provider_id = "manual_test-provider"

medusaIntegrationTestRunner({
  env,
  testSuite: ({ getContainer }) => {
    let service: IFulfillmentModuleService
    let container

    beforeAll(() => {
      container = getContainer()
      service = container.resolve(Modules.FULFILLMENT)
    })

    describe("Fulfillment workflows", () => {
      let fulfillmentSet: FulfillmentSetDTO
      let serviceZone: ServiceZoneDTO
      let shippingProfile: ShippingProfileDTO

      beforeEach(async () => {
        shippingProfile = await service.createShippingProfiles({
          name: "test",
          type: "default",
        })

        fulfillmentSet = await service.createFulfillmentSets({
          name: "Test fulfillment set",
          type: "manual_test",
        })

        serviceZone = await service.createServiceZones({
          name: "Test service zone",
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [
            {
              type: "country",
              country_code: "US",
            },
          ],
        })

        const stockLocationModule = container.resolve(Modules.STOCK_LOCATION)

        const location = await stockLocationModule.createStockLocations({
          name: "Europe",
        })

        const remoteLink = container.resolve(
          ContainerRegistrationKeys.REMOTE_LINK
        )

        await remoteLink.create([
          {
            [Modules.STOCK_LOCATION]: {
              stock_location_id: location.id,
            },
            [Modules.FULFILLMENT]: {
              fulfillment_set_id: fulfillmentSet.id,
            },
          },
          {
            [Modules.STOCK_LOCATION]: {
              stock_location_id: location.id,
            },
            [Modules.FULFILLMENT]: {
              fulfillment_provider_id: "manual_test-provider",
            },
          },
        ])
      })

      it("should update shipping options", async () => {
        const regionService = container.resolve(
          Modules.REGION
        ) as IRegionModuleService

        const [region] = await regionService.createRegions([
          {
            name: "Test region",
            currency_code: "eur",
            countries: ["fr"],
          },
        ])

        const shippingOptionData: FulfillmentWorkflow.CreateShippingOptionsWorkflowInput =
          {
            name: "Test shipping option",
            price_type: "flat",
            service_zone_id: serviceZone.id,
            shipping_profile_id: shippingProfile.id,
            provider_id,
            type: {
              code: "manual-type",
              label: "Manual Type",
              description: "Manual Type Description",
            },
            prices: [
              {
                currency_code: "usd",
                amount: 10,
              },
              {
                region_id: region.id,
                amount: 100,
              },
              {
                currency_code: "dkk",
                amount: 1000,
              },
            ],
            rules: [
              {
                attribute: "total",
                operator: RuleOperator.EQ,
                value: "100",
              },
            ],
          }

        const { result } = await createShippingOptionsWorkflow(container).run({
          input: [shippingOptionData],
        })

        const remoteQuery = container.resolve(
          ContainerRegistrationKeys.REMOTE_QUERY
        )

        let remoteQueryObject = remoteQueryObjectFromString({
          entryPoint: "shipping_option",
          variables: {
            id: result[0].id,
          },
          fields: [
            "id",
            "name",
            "price_type",
            "service_zone_id",
            "shipping_profile_id",
            "provider_id",
            "data",
            "metadata",
            "type.*",
            "created_at",
            "updated_at",
            "deleted_at",
            "shipping_option_type_id",
            "prices.*",
          ],
        })

        const [createdShippingOption] = await remoteQuery(remoteQueryObject)

        const usdPrice = createdShippingOption.prices.find((price) => {
          return price.currency_code === "usd"
        })

        const dkkPrice = createdShippingOption.prices.find((price) => {
          return price.currency_code === "dkk"
        })

        const updateData: UpdateShippingOptionsWorkflowInput = {
          id: createdShippingOption.id,
          name: "Test shipping option",
          price_type: "flat",
          type: {
            code: "manual-type",
            label: "Manual Type",
            description: "Manual Type Description",
          },
          prices: [
            // We keep the usd price as is
            // update the dkk price to 100
            // delete the third price eur
            // create a new eur one instead
            usdPrice,
            {
              ...dkkPrice,
              amount: 100,
            },
            {
              region_id: region.id,
              amount: 1000,
            },
          ],
        }

        await updateShippingOptionsWorkflow(container).run({
          input: [updateData],
        })

        const [updatedShippingOption] = await remoteQuery(remoteQueryObject)

        const prices = updatedShippingOption.prices
        delete updatedShippingOption.prices

        expect(updatedShippingOption).toEqual(
          expect.objectContaining({
            id: result[0].id,
            name: updateData.name,
            price_type: updateData.price_type,
            service_zone_id: serviceZone.id,
            shipping_profile_id: shippingProfile.id,
            provider_id: provider_id,
            data: null,
            metadata: null,
            type: expect.objectContaining({
              id: expect.any(String),
              code: updateData.type.code,
              label: updateData.type.label,
              description: updateData.type.description,
            }),
            shipping_option_type_id: expect.any(String),
          })
        )

        expect(prices).toHaveLength(3)
        expect(prices).toContainEqual(
          expect.objectContaining({
            currency_code: "usd",
            amount: 10,
          })
        )
        expect(prices).toContainEqual(
          expect.objectContaining({
            currency_code: "eur",
            amount: 1000,
          })
        )
        expect(prices).toContainEqual(
          expect.objectContaining({
            currency_code: "dkk",
            amount: 100,
          })
        )
      })

      it("should fail on non-existent region update shipping options", async () => {
        const regionService = container.resolve(
          Modules.REGION
        ) as IRegionModuleService

        const [region] = await regionService.createRegions([
          {
            name: "Test region",
            currency_code: "eur",
            countries: ["fr"],
          },
        ])

        const shippingOptionData: FulfillmentWorkflow.CreateShippingOptionsWorkflowInput =
          {
            name: "Test shipping option",
            price_type: "flat",
            service_zone_id: serviceZone.id,
            shipping_profile_id: shippingProfile.id,
            provider_id,
            type: {
              code: "manual-type",
              label: "Manual Type",
              description: "Manual Type Description",
            },
            prices: [
              {
                currency_code: "usd",
                amount: 10,
              },
              {
                region_id: region.id,
                amount: 100,
              },
              {
                currency_code: "dkk",
                amount: 1000,
              },
            ],
            rules: [
              {
                attribute: "total",
                operator: RuleOperator.EQ,
                value: "100",
              },
            ],
          }

        const { result } = await createShippingOptionsWorkflow(container).run({
          input: [shippingOptionData],
        })

        const remoteQuery = container.resolve(
          ContainerRegistrationKeys.REMOTE_QUERY
        )

        let remoteQueryObject = remoteQueryObjectFromString({
          entryPoint: "shipping_option",
          variables: {
            id: result[0].id,
          },
          fields: [
            "id",
            "name",
            "price_type",
            "service_zone_id",
            "shipping_profile_id",
            "provider_id",
            "data",
            "metadata",
            "type.*",
            "created_at",
            "updated_at",
            "deleted_at",
            "shipping_option_type_id",
            "prices.*",
          ],
        })

        const [createdShippingOption] = await remoteQuery(remoteQueryObject)

        const usdPrice = createdShippingOption.prices.find((price) => {
          return price.currency_code === "usd"
        })

        const dkkPrice = createdShippingOption.prices.find((price) => {
          return price.currency_code === "dkk"
        })

        const updateData: UpdateShippingOptionsWorkflowInput = {
          id: createdShippingOption.id,
          name: "Test shipping option",
          price_type: "flat",
          type: {
            code: "manual-type",
            label: "Manual Type",
            description: "Manual Type Description",
          },
          prices: [
            // We keep the usd price as is
            // update the dkk price to 100
            // delete the third price eur
            // create a new eur one instead
            usdPrice,
            {
              ...dkkPrice,
              amount: 100,
            },
            {
              region_id: region.id,
              amount: 1000,
            },
          ],
        }

        await regionService.softDeleteRegions([region.id])

        const { errors } = await updateShippingOptionsWorkflow(container).run({
          input: [updateData],
          throwOnError: false,
        })

        expect(errors[0].error.message).toEqual(
          `Cannot create prices for non-existent regions. Region with ids [${region.id}] were not found.`
        )
      })

      it("should revert the shipping options", async () => {
        const regionService = container.resolve(
          Modules.REGION
        ) as IRegionModuleService

        const [region] = await regionService.createRegions([
          {
            name: "Test region",
            currency_code: "eur",
            countries: ["fr"],
          },
        ])

        const shippingOptionData: FulfillmentWorkflow.CreateShippingOptionsWorkflowInput =
          {
            name: "Test shipping option",
            price_type: "flat",
            service_zone_id: serviceZone.id,
            shipping_profile_id: shippingProfile.id,
            provider_id,
            type: {
              code: "manual-type",
              label: "Manual Type",
              description: "Manual Type Description",
            },
            prices: [
              {
                currency_code: "usd",
                amount: 10,
              },
              {
                region_id: region.id,
                amount: 100,
              },
            ],
            rules: [
              {
                attribute: "total",
                operator: RuleOperator.EQ,
                value: "100",
              },
            ],
          }

        const updateWorkflow = await updateShippingOptionsWorkflow(container)

        updateWorkflow.addAction(
          "throw",
          {
            invoke: async function failStep() {
              throw new Error(`Failed to update shipping options`)
            },
          },
          {
            noCompensation: true,
          }
        )

        const { result } = await createShippingOptionsWorkflow(container).run({
          input: [shippingOptionData],
        })

        const updateData: UpdateShippingOptionsWorkflowInput = {
          id: result[0].id,
          name: "Test shipping option",
          price_type: "flat",
          type: {
            code: "manual-type",
            label: "Manual Type",
            description: "Manual Type Description",
          },
        }

        const { errors } = await updateWorkflow.run({
          input: [updateData],
          throwOnError: false,
        })

        expect(errors).toHaveLength(1)
        expect(errors[0].error.message).toEqual(
          `Failed to update shipping options`
        )

        const remoteQuery = container.resolve(
          ContainerRegistrationKeys.REMOTE_QUERY
        )

        const remoteQueryObject = remoteQueryObjectFromString({
          entryPoint: "shipping_option",
          fields: [
            "id",
            "name",
            "price_type",
            "service_zone_id",
            "shipping_profile_id",
            "provider_id",
            "data",
            "metadata",
            "type.*",
            "created_at",
            "updated_at",
            "deleted_at",
            "shipping_option_type_id",
          ],
        })

        const createdShippingOptions = await remoteQuery(remoteQueryObject)

        expect(createdShippingOptions).toHaveLength(1)
        expect(createdShippingOptions[0]).toEqual(
          expect.objectContaining({
            name: shippingOptionData.name,
            price_type: shippingOptionData.price_type,
            service_zone_id: serviceZone.id,
            shipping_profile_id: shippingProfile.id,
            provider_id: provider_id,
            data: null,
            metadata: null,
            shipping_option_type_id: expect.any(String),
            type: expect.objectContaining({
              id: expect.any(String),
              code: shippingOptionData.type.code,
              label: shippingOptionData.type.label,
              description: shippingOptionData.type.description,
            }),
          })
        )
      })

      /**
       * Pagly: the undo puts back every price the save changed, dropped or
       * added, with all its conditions.
       */
      describe("prices with conditions", () => {
        const itemTotal = (operator, value: number) => ({
          attribute: "item_total",
          operator,
          value,
        })

        const storedPrices = async (...ids: string[]) => {
          const { data } = await container
            .resolve(ContainerRegistrationKeys.QUERY)
            .graph({
              entity: "shipping_option",
              fields: ["id", "prices.*", "prices.price_rules.*"],
              filters: { id: ids },
            })

          return data
            .flatMap((option) => option.prices)
            .map((price) => ({
              id: price.id,
              currency_code: price.currency_code,
              amount: price.amount,
              rules_count: price.rules_count,
              rules: price.price_rules
                .map(
                  (rule) => `${rule.attribute} ${rule.operator} ${rule.value}`
                )
                .sort(),
            }))
            .sort((a, b) => a.id.localeCompare(b.id))
        }

        /** Two options: 250 up to 4000 and free from 4001 in a region, and 300 for the rest. */
        const setOptions = async () => {
          const [region] = await container
            .resolve(Modules.REGION)
            .createRegions([
              { name: "Uruguay", currency_code: "uyu", countries: ["uy"] },
            ])
          const { result } = await createShippingOptionsWorkflow(container).run(
            {
              input: ["Home", "Agency"].map((name) => ({
                name,
                price_type: "flat",
                service_zone_id: serviceZone.id,
                shipping_profile_id: shippingProfile.id,
                provider_id,
                type: { code: name, label: name, description: name },
                prices: [
                  { currency_code: "uyu", amount: 300 },
                  {
                    region_id: region.id,
                    amount: 250,
                    rules: [itemTotal("lte", 4000)],
                  },
                  {
                    region_id: region.id,
                    amount: 0,
                    rules: [itemTotal("gte", 4001)],
                  },
                ],
              })) as FulfillmentWorkflow.CreateShippingOptionsWorkflowInput[],
            }
          )
          const [home, agency] = result.map(({ id }) => id)

          return { region, home, agency }
        }

        const priceOf = (prices, amount: number) =>
          prices.find((price) => price.amount === amount)!

        const saveAndFail = async (input) => {
          const workflow = updateShippingOptionsWorkflow(container)
          workflow.addAction(
            "throw",
            {
              invoke: async function failStep() {
                throw new Error(`a later step failed`)
              },
            },
            { noCompensation: true }
          )
          const { errors } = await workflow.run({ input, throwOnError: false })

          // Only the later step: the save itself worked, and so did its undo
          expect(errors.map((e) => e.error.message)).toEqual([
            "a later step failed",
          ])
        }

        it("go back as they were when a later step fails", async () => {
          const { region, home, agency } = await setOptions()
          const before = await storedPrices(home, agency)
          const homes = await storedPrices(home)

          expect(before.map(({ rules_count }) => rules_count).sort()).toEqual([
            0, 0, 2, 2, 2, 2,
          ])

          await saveAndFail([
            {
              id: home,
              prices: [
                // The 300 is dropped, the 250 has other conditions, the free
                // one only another amount, and one is new
                {
                  id: priceOf(homes, 250).id,
                  region_id: region.id,
                  amount: 1,
                  rules: [itemTotal("gte", 1)],
                },
                { id: priceOf(homes, 0).id, amount: 2 },
                { currency_code: "usd", amount: 3 },
              ],
            },
            { id: agency, prices: [{ currency_code: "uyu", amount: 4 }] },
          ])

          expect(await storedPrices(home, agency)).toEqual(before)
        })

        it("are each option's own when several are saved, in any order", async () => {
          const { home, agency } = await setOptions()

          for (const ids of [
            [home, agency],
            [agency, home],
          ]) {
            await updateShippingOptionsWorkflow(container).run({
              input: ids.map((id) => ({
                id,
                prices: [{ currency_code: "uyu", amount: id === home ? 1 : 2 }],
              })),
            })

            expect(
              (await storedPrices(home)).map(({ amount }) => amount)
            ).toEqual([1])
            expect(
              (await storedPrices(agency)).map(({ amount }) => amount)
            ).toEqual([2])
          }
        })

        it("stay as they were in every option when one of them can't be saved", async () => {
          const { home, agency } = await setOptions()
          const before = await storedPrices(home, agency)

          const { errors } = await updateShippingOptionsWorkflow(container).run(
            {
              input: [
                { id: home, prices: [{ currency_code: "uyu", amount: 4 }] },
                {
                  id: agency,
                  prices: [
                    {
                      currency_code: "uyu",
                      amount: 5,
                      rules: [itemTotal("not an operator", 1)],
                    },
                  ],
                },
              ] as UpdateShippingOptionsWorkflowInput[],
              throwOnError: false,
            }
          )

          expect(errors[0].error.message).toContain("operator should be one of")
          expect(await storedPrices(home, agency)).toEqual(before)
        })

        it("go to another currency only with the conditions they have there", async () => {
          const { region, home } = await setOptions()
          const before = await storedPrices(home)
          const { id } = priceOf(before, 250)
          const save = (price) =>
            updateShippingOptionsWorkflow(container).run({
              input: [
                { id: home, prices: [{ id, currency_code: "usd", ...price }] },
              ],
              throwOnError: false,
            })

          const { errors } = await save({ amount: 8 })
          expect(errors[0].error.message).toEqual(
            `Price ${id} has conditions: send its rules to move it to another currency`
          )
          expect(await storedPrices(home)).toEqual(before)

          await save({ amount: 8, rules: [itemTotal("lte", 100)] })
          expect(await storedPrices(home)).toEqual([
            expect.objectContaining({
              id,
              currency_code: "usd",
              amount: 8,
              rules: ["item_total lte 100"],
            }),
          ])

          // Its region alone isn't a condition of that kind
          await updateShippingOptionsWorkflow(container).run({
            input: [
              {
                id: home,
                prices: [{ id, region_id: region.id, amount: 250, rules: [] }],
              },
            ],
          })
          await save({ amount: 9 })
          expect(await storedPrices(home)).toEqual([
            expect.objectContaining({
              id,
              currency_code: "usd",
              amount: 9,
              rules: [],
            }),
          ])
        })

        it("keep their conditions when their region's currency changed", async () => {
          const { region, home } = await setOptions()
          const { id } = priceOf(await storedPrices(home), 250)
          await container
            .resolve(Modules.REGION)
            .updateRegions(region.id, { currency_code: "usd" })

          await updateShippingOptionsWorkflow(container).run({
            input: [
              {
                id: home,
                prices: [{ id, region_id: region.id, amount: 8 }],
              },
            ],
          })

          expect(await storedPrices(home)).toEqual([
            expect.objectContaining({
              id,
              currency_code: "usd",
              amount: 8,
              rules: ["item_total lte 4000", `region_id eq ${region.id}`],
            }),
          ])
        })

        it("are refused when an option is sent twice", async () => {
          const { home } = await setOptions()
          const before = await storedPrices(home)

          const { errors } = await updateShippingOptionsWorkflow(container).run(
            {
              input: [
                { id: home },
                { id: home, prices: [{ currency_code: "uyu", amount: 5 }] },
              ],
              throwOnError: false,
            }
          )

          expect(errors[0].error.message).toEqual(
            "Each shipping option can be sent only once"
          )
          expect(await storedPrices(home)).toEqual(before)
        })

        it("are never taken from another option saved with it", async () => {
          const { home, agency } = await setOptions()
          const before = await storedPrices(home, agency)
          const prices = [
            {
              id: priceOf(await storedPrices(home), 300).id,
              currency_code: "uyu",
              amount: 310,
            },
          ]

          const { errors } = await updateShippingOptionsWorkflow(container).run(
            {
              input: [
                { id: home, prices },
                { id: agency, prices },
              ],
              throwOnError: false,
            }
          )

          expect(errors[0].error.message).toEqual(
            `Price ${prices[0].id} is of another shipping option`
          )
          expect(await storedPrices(home, agency)).toEqual(before)
        })
      })
    })
  },
})
