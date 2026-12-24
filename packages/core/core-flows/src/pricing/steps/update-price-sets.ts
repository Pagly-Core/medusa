import type {
  IPricingModuleService,
  PricingTypes,
} from "@medusajs/framework/types"
import {
  MedusaError,
  Modules,
  PricingRuleOperator,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * The data to update price sets. You can either update price sets with a selector
 * or by providing IDs in the price set objects to update.
 */
export type UpdatePriceSetsStepInput =
  | {
      /**
       * The filters to select which price sets to update.
       */
      selector?: PricingTypes.FilterablePriceSetProps
      /**
       * The data to update the price sets with.
       */
      update?: PricingTypes.UpdatePriceSetDTO
    }
  | {
      /**
       * The price sets to update.
       */
      price_sets: PricingTypes.UpsertPriceSetDTO[]
    }

/**
 * Pagly: what the undo saves, one entry per price set with all its prices. The
 * pricing module deletes the prices a set is updated without, and takes the
 * conditions of a price as `rules`, not as the `price_rules` it reads.
 * Prices of a price list aren't here: updating a set doesn't touch them.
 */
const getPriceSetsToRestore = async (
  pricingModule: IPricingModuleService,
  priceSetIds: string[]
): Promise<PricingTypes.UpsertPriceSetDTO[]> => {
  const pricesBySet = new Map<string, PricingTypes.CreatePricesDTO[]>(
    priceSetIds.map((id) => [id, []])
  )

  if (!pricesBySet.size) {
    return []
  }

  const prices = await pricingModule.listPrices(
    {
      price_set_id: [...pricesBySet.keys()],
      price_list_id: null,
    } as unknown as PricingTypes.FilterablePriceProps,
    { relations: ["price_rules"] }
  )

  for (const price of prices) {
    const restored = {
      id: price.id,
      title: price.title,
      currency_code: price.currency_code!,
      amount: price.amount!,
      min_quantity: price.min_quantity,
      max_quantity: price.max_quantity,
      // Always sent, so a condition that the save added is removed
      rules: getRulesToRestore(price.price_rules ?? []),
    }

    pricesBySet.get(price.price_set_id!)!.push(restored)
  }

  return Array.from(pricesBySet, ([id, prices]) => ({ id, prices }))
}

const getRulesToRestore = (
  priceRules: PricingTypes.PriceRuleDTO[]
): PricingTypes.CreatePriceSetPriceRules => {
  const conditions: Record<string, PricingTypes.PriceRuleDTO[]> = {}

  for (const rule of priceRules) {
    ;(conditions[rule.attribute] ??= []).push(rule)
  }

  const rules: PricingTypes.CreatePriceSetPriceRules = {}

  for (const [attribute, [first, ...others]] of Object.entries(conditions)) {
    rules[attribute] =
      first.operator === PricingRuleOperator.EQ && !others.length
        ? first.value
        : // Values are stored as text and taken as numbers
          [first, ...others].map(({ operator, value }) => ({
            operator,
            value: Number(value),
          }))
  }

  return rules
}

export const updatePriceSetsStepId = "update-price-sets"
/**
 * This step updates price sets.
 *
 * @example
 * const data = updatePriceSetsStep({
 *   selector: {
 *     id: ["pset_123"]
 *   },
 *   update: {
 *     prices: [
 *       {
 *         amount: 10,
 *         currency_code: "usd",
 *       }
 *     ]
 *   }
 * })
 */
export const updatePriceSetsStep = createStep(
  updatePriceSetsStepId,
  async (data: UpdatePriceSetsStepInput, { container }) => {
    const pricingModule = container.resolve<IPricingModuleService>(
      Modules.PRICING
    )

    if ("price_sets" in data) {
      if (data.price_sets.some((p) => !p.id)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Price set id is required when doing a batch update"
        )
      }

      const prevData = await getPriceSetsToRestore(
        pricingModule,
        data.price_sets.map((p) => p.id!)
      )

      const priceSets = await pricingModule.upsertPriceSets(data.price_sets)
      return new StepResponse(priceSets, prevData)
    }

    if (!data.selector || !data.update) {
      return new StepResponse([], null)
    }

    const priceSets = await pricingModule.listPriceSets(data.selector, {
      select: ["id"],
    })
    const dataBeforeUpdate = await getPriceSetsToRestore(
      pricingModule,
      priceSets.map((p) => p.id)
    )

    const updatedPriceSets = await pricingModule.updatePriceSets(
      data.selector,
      data.update
    )

    return new StepResponse(updatedPriceSets, dataBeforeUpdate)
  },
  async (revertInput, { container }) => {
    const pricingModule = container.resolve<IPricingModuleService>(
      Modules.PRICING
    )

    if (!revertInput) {
      return
    }

    await pricingModule.upsertPriceSets(revertInput)
  }
)
