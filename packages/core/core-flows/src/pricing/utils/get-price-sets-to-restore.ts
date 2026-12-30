import type {
  IPricingModuleService,
  PricingTypes,
} from "@medusajs/framework/types"
import { getPriceToRestore } from "./get-price-to-restore"

/**
 * Pagly: what the undo of a save of price sets saves back, one entry per price
 * set with all its prices. The pricing module deletes the prices a set is
 * updated without. Prices of a price list aren't here: updating a set doesn't
 * touch them.
 */
export const getPriceSetsToRestore = async (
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
    pricesBySet.get(price.price_set_id!)!.push(getPriceToRestore(price))
  }

  return Array.from(pricesBySet, ([id, prices]) => ({ id, prices }))
}
