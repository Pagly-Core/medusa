import {
  CreatePriceDTO,
  CreatePriceSetPriceRules,
  CreatePricesDTO,
  FulfillmentWorkflow,
  IPricingModuleService,
  IRegionModuleService,
  RemoteQueryFunction,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  LINKS,
  MedusaError,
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
  storedPrices: Map<string, CreatePricesDTO>
): CreatePriceDTO[] {
  if (!prices) {
    return []
  }

  const shippingOptionPrices = prices.map((price) => {
    const { rules = [] } = price
    const additionalRules: CreatePriceSetPriceRules = {}
    const stored = storedPrices.get(price.id!)
    const currencyCode =
      "region_id" in price
        ? regionToCurrencyMap.get(price.region_id!)
        : "currency_code" in price
        ? price.currency_code
        : undefined
    const { region_id: storedRegionId, ...storedConditions } =
      stored?.rules ?? {}
    // Pagly: a stored price keeps the conditions that aren't sent. The amounts
    // in them say nothing in another currency, so there they have to be sent
    const isMoved =
      !!stored &&
      !!currencyCode &&
      currencyCode.toLowerCase() !== stored.currency_code &&
      !("region_id" in price && price.region_id === storedRegionId)

    if (isMoved && !price.rules && Object.keys(storedConditions).length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Price ${price.id} has conditions: send its rules to move it to another currency`
      )
    }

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
      const regionId = price.region_id
      delete price.region_id
      return {
        ...price,
        currency_code: currencyCode!,
        amount: price.amount,
        rules: {
          region_id: regionId,
          ...(price.rules ? additionalRules : storedConditions),
        },
      }
    }

    if (!price.rules && !isMoved) {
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

    // Pagly: the prices of one of the two would be lost
    if (new Set(data.map(({ id }) => id)).size !== data.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Each shipping option can be sent only once"
      )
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
    const storedPricesBySet = new Map(
      priceSetsToRestore.map(({ id, prices = [] }) => [
        id!,
        new Map(prices.map((price) => [price.id!, price])),
      ])
    )

    const shippingOptionPricesMap = new Map(
      optionPriceSets.map((currentShippingOptionDataItem) => {
        const shippingOptionData = data.find(
          (d) => d.id === currentShippingOptionDataItem.shipping_option_id
        )!
        const storedPrices = storedPricesBySet.get(
          currentShippingOptionDataItem.price_set_id
        )!

        // Pagly: the module would take the price from the other option
        const taken = shippingOptionData.prices?.find(
          ({ id }) =>
            id &&
            !storedPrices.has(id) &&
            [...storedPricesBySet.values()].some((prices) => prices.has(id))
        )
        if (taken) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Price ${taken.id} is of another shipping option`
          )
        }

        const pricesData = shippingOptionData?.prices?.map((priceData) => {
          return {
            ...priceData,
            price_set_id: currentShippingOptionDataItem.price_set_id,
          }
        })

        const buildPricesData =
          pricesData &&
          buildPrices(pricesData, regionToCurrencyMap, storedPrices)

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
    const priceSets = data.flatMap(({ id }) => {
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
