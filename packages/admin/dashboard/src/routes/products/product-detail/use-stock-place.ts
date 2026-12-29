import { useState } from "react"

import { placesOf } from "./product-facts"
import { ProductPageFacts, StockPlace } from "./use-product-page-facts"

/**
 * Pagly: where the new variants' units go. Only a store that sells from
 * several places has to say: it starts where the product's other variants
 * are, when that is one place, else at the store's own.
 */
export const useStockPlace = (
  { variants, sellsFrom }: ProductPageFacts,
  isAsked: boolean
) => {
  const [picked, pick] = useState<string | null>(null)
  const kept = [...placesOf(variants)]
  const has = (id: string | null) => sellsFrom.find((place) => place.id === id)

  return {
    /** Empty while there is nothing to choose. */
    places: isAsked && sellsFrom.length > 1 ? sellsFrom : NO_PLACES,
    place: (
      has(picked) ??
      (kept.length === 1 ? has(kept[0]) : undefined) ??
      sellsFrom[0]
    )?.id,
    pick,
  }
}

const NO_PLACES: StockPlace[] = []
