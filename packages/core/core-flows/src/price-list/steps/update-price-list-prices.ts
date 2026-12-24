import {
  IPricingModuleService,
  UpdatePriceListPriceDTO,
  UpdatePriceListPricesDTO,
  UpdatePriceListPriceWorkflowDTO,
  UpdatePriceListPriceWorkflowStepDTO,
} from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  getPriceListPricesUndo,
  listPricesBeforeSave,
  undoPriceListPrices,
} from "../utils/undo-price-list-prices"

export const updatePriceListPricesStepId = "update-price-list-prices"
/**
 * This step updates a price list's prices.
 *
 * @example
 * const data = updatePriceListPricesStep({
 *   data: [{
 *    id: "plist_123",
 *     prices: [
 *       {
 *         id: "price_123",
 *         currency_code: "USD",
 *         amount: 1000,
 *         variant_id: "variant_123",
 *       }
 *     ]
 *   }],
 *   variant_price_map: {
 *     "variant_123": "pset_123"
 *   }
 * })
 */
export const updatePriceListPricesStep = createStep(
  updatePriceListPricesStepId,
  async (stepInput: UpdatePriceListPriceWorkflowStepDTO, { container }) => {
    const { data = [], variant_price_map: variantPriceSetMap } = stepInput
    const priceListPricesToUpdate: UpdatePriceListPricesDTO[] = []
    const pricingModule = container.resolve<IPricingModuleService>(
      Modules.PRICING
    )

    for (const priceListData of data) {
      const pricesToUpdate: UpdatePriceListPriceDTO[] = []
      const { prices = [], id } = priceListData

      for (const price of prices) {
        const toPush = {
          ...price,
          price_set_id: variantPriceSetMap[price.variant_id!],
        } as UpdatePriceListPriceDTO
        delete (toPush as Partial<UpdatePriceListPriceWorkflowDTO>).variant_id

        pricesToUpdate.push(toPush)
      }

      priceListPricesToUpdate.push({
        price_list_id: id,
        prices: pricesToUpdate,
      })
    }

    if (!priceListPricesToUpdate.length) {
      return new StepResponse([], null)
    }

    const pricesBefore = await listPricesBeforeSave(
      pricingModule,
      priceListPricesToUpdate
    )
    const ordinaryPrice = pricesBefore.find((price) => !price.price_list_id)

    if (ordinaryPrice) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Price with id: ${ordinaryPrice.id} is not in a price list`
      )
    }

    const updatedPrices = await pricingModule.updatePriceListPrices(
      priceListPricesToUpdate
    )

    return new StepResponse(
      updatedPrices,
      getPriceListPricesUndo(pricesBefore, updatedPrices)
    )
  },
  async (undo, { container }) => {
    if (!undo) {
      return
    }

    const pricingModule = container.resolve<IPricingModuleService>(
      Modules.PRICING
    )

    await undoPriceListPrices(pricingModule, undo)
  }
)
