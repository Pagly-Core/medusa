import type {
  IPricingModuleService,
  PricingTypes,
} from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { getPriceSetsToRestore } from "../utils/get-price-sets-to-restore"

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
