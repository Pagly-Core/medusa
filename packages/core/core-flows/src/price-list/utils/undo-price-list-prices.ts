import type {
  IPricingModuleService,
  PricingTypes,
} from "@medusajs/framework/types"
import { promiseAll } from "@medusajs/framework/utils"
import { getPriceToRestore } from "../../pricing/utils/get-price-to-restore"

type StoredPrice = PricingTypes.PriceDTO & { price_list_id?: string | null }

type SavedPrices = {
  price_list_id: string
  prices: { id?: string; price_set_id: string }[]
}[]

/**
 * Pagly: what the undo of a save of price list prices does.
 */
export type PriceListPricesUndo = {
  /**
   * The IDs of the prices that the save added.
   */
  added: string[]
  /**
   * The stored prices that the save changed, as they were.
   */
  changed: {
    price_list_id: string
    price: PricingTypes.UpdatePriceListPriceDTO
  }[]
}

/**
 * Pagly: every stored price that a save of price list prices can change. The
 * pricing module updates a price sent with its ID, wherever it is, and also the
 * price of the same list and set that a sent one matches. A price sent with its
 * ID is read even if it's removed, since one save can both change a price and
 * remove it. A sent price never matches a removed one, and a set can have many.
 */
export const listPricesBeforeSave = async (
  pricingModule: IPricingModuleService,
  data: SavedPrices
): Promise<StoredPrice[]> => {
  const prices = data.flatMap((list) => list.prices)

  if (!prices.length) {
    return []
  }

  return await pricingModule.listPrices(
    {
      $or: [
        { id: prices.flatMap((price) => price.id ?? []) },
        {
          price_list_id: data.map((list) => list.price_list_id),
          price_set_id: prices.map((price) => price.price_set_id),
          deleted_at: null,
        } as PricingTypes.FilterablePriceProps,
      ],
    },
    { relations: ["price_rules"], withDeleted: true }
  )
}

/**
 * Pagly: the undo of a save, out of the prices stored before it and the ones
 * it returned.
 */
export const getPriceListPricesUndo = (
  before: StoredPrice[],
  saved: PricingTypes.PriceDTO[]
): PriceListPricesUndo => {
  const beforeById = new Map(before.map((price) => [price.id, price]))
  const undo: PriceListPricesUndo = { added: [], changed: [] }

  for (const { id } of saved) {
    const price = beforeById.get(id)

    if (!price) {
      undo.added.push(id)
    } else if (price.price_list_id) {
      undo.changed.push({
        price_list_id: price.price_list_id,
        price: {
          ...getPriceToRestore(price),
          price_set_id: price.price_set_id!,
        } as PricingTypes.UpdatePriceListPriceDTO,
      })
    }
  }

  return undo
}

export const undoPriceListPrices = async (
  pricingModule: IPricingModuleService,
  { added, changed }: PriceListPricesUndo
): Promise<void> => {
  if (added.length) {
    await pricingModule.removePrices(added)
  }

  if (!changed.length) {
    return
  }

  // Saving a price that was deleted since would create it again, and saving to
  // a price list that was removed since is refused
  const [prices, priceLists] = await promiseAll([
    pricingModule.listPrices(
      { id: changed.map((change) => change.price.id) },
      { select: ["id"], withDeleted: true }
    ),
    pricingModule.listPriceLists(
      { id: changed.map((change) => change.price_list_id) },
      { select: ["id"] }
    ),
  ])
  const priceIds = new Set(prices.map((price) => price.id))
  const priceListIds = new Set(priceLists.map((list) => list.id))

  const pricesByList = new Map<
    string,
    PricingTypes.UpdatePriceListPriceDTO[]
  >()

  for (const { price_list_id, price } of changed) {
    if (!priceIds.has(price.id) || !priceListIds.has(price_list_id)) {
      continue
    }

    pricesByList.set(price_list_id, [
      ...(pricesByList.get(price_list_id) ?? []),
      price,
    ])
  }

  if (pricesByList.size) {
    await pricingModule.updatePriceListPrices(
      Array.from(pricesByList, ([price_list_id, prices]) => ({
        price_list_id,
        prices,
      }))
    )
  }
}
