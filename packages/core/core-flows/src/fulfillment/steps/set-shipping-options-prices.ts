import {
  CreatePriceDTO,
  CreatePriceSetPriceRules,
  FulfillmentWorkflow,
  IPricingModuleService,
  IRegionModuleService,
  RemoteQueryFunction,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  LINKS,
  Modules,
  isDefined,
  isString,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { getPriceSetsToRestore } from "../../pricing/utils/get-price-sets-to-restore"

interface PriceRegionId {
  region_id: string
  amount: number
}

/**
 * The data to set the prices of a shipping option.
 */
export type SetShippingOptionsPricesStepInput = {
  /**
   * The ID of the shipping option.
   */
  id: string
  /**
   * The prices of the shipping option.
   */
  prices?: FulfillmentWorkflow.UpdateShippingOptionPriceRecord[]
}[]

async function getShippingOptionPriceSets(
  shippingOptionIds: string[],
  { remoteQuery }: { remoteQuery: RemoteQueryFunction }
): Promise<{ shipping_option_id: string; price_set_id: string }[]> {
  return (await remoteQuery({
    service: LINKS.ShippingOptionPriceSet,
    variables: {
      filters: { shipping_option_id: shippingOptionIds },
    },
    fields: ["shipping_option_id", "price_set_id"],
  } as any)) as { shipping_option_id: string; price_set_id: string }[]
}

function buildPrices(
  prices: SetShippingOptionsPricesStepInput[0]["prices"],
  regionToCurrencyMap: Map<string, string>,
  storedRules: Map<string, CreatePriceSetPriceRules>
): CreatePriceDTO[] {
  if (!prices) {
    return []
  }

  const shippingOptionPrices = prices.map((price) => {
    const { rules = [] } = price
    const additionalRules: CreatePriceSetPriceRules = {}
    // Pagly: a stored price keeps the conditions that aren't sent
    const { region_id: storedRegionId, ...storedConditions } =
      storedRules.get(price.id!) ?? {}

    for (const rule of rules) {
      let existingPriceRules = additionalRules[rule.attribute]

      if (isString(existingPriceRules)) {
        continue
      }

      existingPriceRules ||= []

      existingPriceRules.push({
        operator: rule.operator,
        value: rule.value,
      })

      additionalRules[rule.attribute] = existingPriceRules
    }

    if ("region_id" in price) {
      const currency_code = regionToCurrencyMap.get(price.region_id!)!
      const regionId = price.region_id
      delete price.region_id
      return {
        ...price,
        currency_code: currency_code,
        amount: price.amount,
        rules: {
          region_id: regionId,
          ...(price.rules ? additionalRules : storedConditions),
        },
      }
    }

    if (!price.rules) {
      return price
    }

    if ("currency_code" in price) {
      return {
        ...price,
        amount: price.amount,
        rules: {
          ...additionalRules,
        },
      }
    }

    return {
      ...price,
      rules: {
        ...(storedRegionId && { region_id: storedRegionId }),
        ...additionalRules,
      },
    }
  })

  return shippingOptionPrices as CreatePriceDTO[]
}

export const setShippingOptionsPricesStepId = "set-shipping-options-prices-step"
/**
 * This step sets the prices of one or more shipping options.
 * 
 * @example
 * const data = setShippingOptionsPricesStep([
 *   {
 *     id: "so_123",
 *     prices: [
 *       {
 *         amount: 1000,
 *         currency_code: "usd",
 *       }
 *     ]
 *   }
 * ])
 */
export const setShippingOptionsPricesStep = createStep(
  setShippingOptionsPricesStepId,
  async (data: SetShippingOptionsPricesStepInput, { container }) => {
    if (!data.length) {
      return
    }

    const regionIds = data
      .map((input) => input.prices)
      .flat()
      .filter((price): price is PriceRegionId => "region_id" in (price ?? {}))
      .map((price) => price.region_id)

    let regionToCurrencyMap: Map<string, string> = new Map()

    if (regionIds.length) {
      const regionService = container.resolve<IRegionModuleService>(
        Modules.REGION
      )
      const regions = await regionService.listRegions(
        {
          id: [...new Set(regionIds)],
        },
        {
          select: ["id", "currency_code"],
        }
      )

      regionToCurrencyMap = new Map(
        regions.map((region) => [region.id, region.currency_code])
      )
    }

    const remoteQuery = container.resolve<RemoteQueryFunction>(
      ContainerRegistrationKeys.REMOTE_QUERY
    )

    const optionPriceSets = await getShippingOptionPriceSets(
      data.map((d) => d.id),
      { remoteQuery }
    )

    const pricingService = container.resolve<IPricingModuleService>(
      Modules.PRICING
    )

    const priceSetsToRestore = await getPriceSetsToRestore(
      pricingService,
      optionPriceSets.map(({ price_set_id }) => price_set_id)
    )
    const storedRules = new Map(
      priceSetsToRestore
        .flatMap(({ prices = [] }) => prices)
        .map((price) => [price.id!, price.rules!])
    )

    const shippingOptionPricesMap = new Map(
      optionPriceSets.map((currentShippingOptionDataItem) => {
        const shippingOptionData = data.find(
          (d) => d.id === currentShippingOptionDataItem.shipping_option_id
        )!
        const pricesData = shippingOptionData?.prices?.map((priceData) => {
          return {
            ...priceData,
            price_set_id: currentShippingOptionDataItem.price_set_id,
          }
        })

        const buildPricesData =
          pricesData &&
          buildPrices(pricesData, regionToCurrencyMap, storedRules)

        return [
          currentShippingOptionDataItem.shipping_option_id,
          {
            price_set_id: currentShippingOptionDataItem.price_set_id,
            prices: buildPricesData,
          },
        ]
      })
    )

    // Pagly: in one call, so either every option is saved or none is
    const optionIds = [...new Set(data.map(({ id }) => id))]
    const priceSets = optionIds.flatMap((id) => {
      const { price_set_id, prices } = shippingOptionPricesMap.get(id)!
      return isDefined(prices) ? [{ id: price_set_id, prices }] : []
    })

    if (priceSets.length) {
      await pricingService.upsertPriceSets(priceSets)
    }

    const savedIds = new Set(priceSets.map(({ id }) => id))

    return new StepResponse(
      void 0,
      priceSetsToRestore.filter(({ id }) => savedIds.has(id!))
    )
  },
  async (rollbackData, { container }) => {
    if (!rollbackData?.length) {
      return
    }

    const pricingService = container.resolve<IPricingModuleService>(
      Modules.PRICING
    )

    await pricingService.upsertPriceSets(rollbackData)
  }
)
