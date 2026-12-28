import { useMemo, useState } from "react"

import { useStockLocations } from "../../../hooks/api/stock-locations"
import { useStore } from "../../../hooks/api/store"
import { FactVariant, placesOf } from "./product-facts"

export type StockPlace = { id: string; name: string }

const LIMIT = 200

/**
 * Pagly: where the new variants' units go. Only a store that sells from
 * several places has to say: it starts where the product's other variants
 * are, when that is one place, else at the store's own.
 */
export const useStockPlace = (variants: FactVariant[], isAsked: boolean) => {
  const { store } = useStore()
  const { stock_locations } = useStockLocations(
    { fields: "id,name,sales_channels.id", limit: LIMIT },
    { enabled: isAsked }
  )
  const [picked, pick] = useState<string | null>(null)

  const places = useMemo((): StockPlace[] => {
    const channel = store?.default_sales_channel_id
    return (stock_locations ?? [])
      .filter(
        ({ sales_channels }) =>
          !channel || sales_channels?.some(({ id }) => id === channel)
      )
      .sort(
        (a, b) =>
          Number(b.id === store?.default_location_id) -
          Number(a.id === store?.default_location_id)
      )
      .map(({ id, name }) => ({ id, name }))
  }, [stock_locations, store])

  const has = (id: string | null | undefined) =>
    places.find((place) => place.id === id)?.id
  const kept = [...placesOf(variants)]

  return {
    /** Empty while there is nothing to choose. */
    places: isAsked && places.length > 1 ? places : NO_PLACES,
    place:
      has(picked) ??
      (kept.length === 1 ? has(kept[0]) : undefined) ??
      places[0]?.id,
    pick,
  }
}

const NO_PLACES: StockPlace[] = []
