import { HttpTypes } from "@medusajs/types"
import { useQueries } from "@tanstack/react-query"
import { useMemo } from "react"

import { usePriceLists } from "../../../hooks/api/price-lists"
import { useProductVariants } from "../../../hooks/api/products"
import { useRegions } from "../../../hooks/api/regions"
import { useStockLocations } from "../../../hooks/api/stock-locations"
import { useStore } from "../../../hooks/api/store"
import { sdk } from "../../../lib/client"
import {
  FactVariant,
  ReadCurrency,
  SalePrice,
  StockCover,
  readCurrency,
  salePrices,
  stockPlaces,
} from "./product-facts"

export type StockPlace = { id: string; name: string }

/** Pagly: what the product page's cards share, loaded once for the page. */
export type ProductPageFacts = ReadCurrency & {
  variants: FactVariant[]
  /** How many stock locations hold this product's units. */
  places: number
  /** Where the store sells from, its own place first. */
  sellsFrom: StockPlace[]
  /** Each variant's price in a running offer. */
  sales: Map<string, SalePrice>
  /** What a part selling without stock says instead of "Sin stock". */
  cover: StockCover
  /** Until the variants and the store's currency are known. */
  isPending: boolean
}

/** Every variant at once, as many as a product can have: the page groups and counts them all. */
const VARIANT_LIMIT = 1000

/** A running offer's prices read at once, per list. */
const OFFER_PRICE_LIMIT = 1000

const REGION_LIMIT = 200

const LOCATION_LIMIT = 200

const VARIANT_FIELDS =
  // Pagly: with more fields than `*prices`, a price's `rules` come back empty
  // unless its rules are asked for, and a region price reads as the main one.
  "title,sku,barcode,ean,upc,thumbnail,variant_rank,*options,*prices,prices.price_rules.attribute,prices.price_rules.value,manage_inventory,allow_backorder,inventory_quantity,*inventory_items.inventory.location_levels"

const LIST_FIELDS =
  // Pagly: the route builds a list's `rules` from its `price_list_rules`. Asked
  // for as `rules` they come empty, and a group's list reads as everybody's.
  "id,title,type,starts_at,ends_at,price_list_rules.attribute,price_list_rules.value"

const isRunning = (list: HttpTypes.AdminPriceList, now: number): boolean =>
  (!list.starts_at || new Date(list.starts_at).getTime() <= now) &&
  (!list.ends_at || new Date(list.ends_at).getTime() > now)

const regionsOf = (list: HttpTypes.AdminPriceList): string[] | undefined =>
  (list.rules as Record<string, string[]> | undefined)?.region_id

/**
 * Whether every shopper who pays in this currency gets the list: it has no
 * rule but its regions', and those are all the ones with the currency.
 */
const isForEveryone = (
  list: HttpTypes.AdminPriceList,
  currency: string,
  regions: HttpTypes.AdminRegion[] | undefined
): boolean => {
  if (Object.keys(list.rules ?? {}).some((rule) => rule !== "region_id")) {
    return false
  }
  const listed = regionsOf(list)

  return (
    !listed ||
    (!!regions &&
      regions
        .filter(
          (r) => r.currency_code?.toLowerCase() === currency.toLowerCase()
        )
        .every((r) => listed.includes(r.id)))
  )
}

type OfferPrice = {
  amount: number
  currency_code: string
  min_quantity?: number | null
  price_set?: { variant?: { id?: string | null } | null } | null
}

export const useProductPageFacts = (
  product: HttpTypes.AdminProduct,
  cover: StockCover
): ProductPageFacts => {
  // No placeholder: another product's variants must never stand in for
  // this one's while they load.
  const { variants, isPending: variantsPending } = useProductVariants(
    product.id,
    { limit: VARIANT_LIMIT, order: "variant_rank", fields: VARIANT_FIELDS }
  )

  const { store, isPending: storePending } = useStore()
  const { stock_locations } = useStockLocations({
    fields: "id,name,sales_channels.id",
    limit: LOCATION_LIMIT,
  })

  // The running lists first, light; then each one's prices with the variant
  // they belong to (a price-list price carries its price set, not a variant).
  const { price_lists } = usePriceLists({
    // The engine's own status word, not a label.
    status: [
      "active",
    ] as unknown as HttpTypes.AdminPriceListListParams["status"],
    limit: 100,
    fields: LIST_FIELDS,
  } as HttpTypes.AdminPriceListListParams)

  // Only a store with a list for a region has to know them.
  const { regions } = useRegions(
    { fields: "id,currency_code", limit: REGION_LIMIT },
    { enabled: !!price_lists?.some(regionsOf) }
  )

  const sellsFrom = useMemo((): StockPlace[] => {
    const channel = store?.default_sales_channel_id
    const isOwn = (id: string) => Number(id === store?.default_location_id)
    return (stock_locations ?? [])
      .filter(
        ({ sales_channels }) =>
          !channel || sales_channels?.some(({ id }) => id === channel)
      )
      .sort((a, b) => isOwn(b.id) - isOwn(a.id))
      .map(({ id, name }) => ({ id, name }))
  }, [stock_locations, store])

  const productVariants = (variants ?? []) as FactVariant[]
  const read = readCurrency(productVariants, store?.supported_currencies)

  const running = useMemo(() => {
    const now = Date.now()
    return (price_lists ?? []).filter(
      (list) =>
        isRunning(list, now) && isForEveryone(list, read.currency, regions)
    )
  }, [price_lists, read.currency, regions])

  const offerPrices = useQueries({
    queries: running.map((list) => ({
      queryFn: () =>
        sdk.admin.priceList.prices(list.id, {
          fields: "amount,currency_code,min_quantity,price_set.variant.id",
          limit: OFFER_PRICE_LIMIT,
        } as HttpTypes.AdminPriceListPriceListParams),
      queryKey: ["pagly", "product-page", "offer-prices", list.id],
    })),
  })

  const offerData = offerPrices.map((query) => query.data)

  // Cheap to rebuild: a few lists' prices, kept for this product's variants
  // only (a list's prices cover every product it discounts).
  const sales = salePrices(
    running.map((list, index) => ({
      title: list.title,
      type: list.type,
      ends_at: list.ends_at,
      prices: (
        (offerData[index] as { prices?: OfferPrice[] } | undefined)?.prices ??
        []
      )
        // One unit's price: what ten together cost is not the variant's price.
        .filter((price) => (price.min_quantity ?? 1) <= 1)
        .map((price) => ({
          amount: price.amount,
          currency_code: price.currency_code,
          variant_id: price.price_set?.variant?.id ?? null,
        })),
    })),
    read.currency,
    productVariants.map((variant) => variant.id)
  )

  return {
    ...read,
    variants: productVariants,
    places: stockPlaces(productVariants),
    sellsFrom,
    sales,
    cover,
    isPending: variantsPending || storePending,
  }
}
