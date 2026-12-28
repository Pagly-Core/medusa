import { HttpTypes } from "@medusajs/types"
import { useQueries } from "@tanstack/react-query"
import { useMemo } from "react"

import { usePriceLists } from "../../../hooks/api/price-lists"
import { useProductVariants } from "../../../hooks/api/products"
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

/** Pagly: what the product page's cards share, loaded once for the page. */
export type ProductPageFacts = ReadCurrency & {
  variants: FactVariant[]
  /** How many stock locations hold this product's units. */
  places: number
  /** Each variant's price in a running offer. */
  sales: Map<string, SalePrice>
  /** What a part selling without stock says instead of "Sin stock". */
  cover: StockCover
  /** Until the variants and the store's currency are known. */
  isPending: boolean
}

/** Every variant at once: the page groups and counts them all. */
const VARIANT_LIMIT = 500

/** A running offer's prices read at once, per list. */
const OFFER_PRICE_LIMIT = 1000

const VARIANT_FIELDS =
  // Pagly: with more fields than `*prices`, a price's `rules` come back empty
  // unless its rules are asked for, and a region price reads as the main one.
  "title,sku,barcode,ean,upc,thumbnail,variant_rank,*options,*prices,prices.price_rules.attribute,prices.price_rules.value,manage_inventory,allow_backorder,inventory_quantity,*inventory_items.inventory.location_levels"

const LIST_FIELDS =
  // Pagly: the route builds a list's `rules` from its `price_list_rules`. Asked
  // for as `rules` they come empty, and a group's list reads as everybody's.
  "id,title,type,starts_at,ends_at,price_list_rules.attribute,price_list_rules.value"

/** Where a list applies, which narrows no shopper of that region. */
const REGION_RULES = ["region_id", "region.id"]

/** Running offers for everyone: no rule but its region's, started, not ended. */
const isRunningForEveryone = (
  list: HttpTypes.AdminPriceList,
  now: number
): boolean =>
  Object.keys(list.rules ?? {}).every((rule) => REGION_RULES.includes(rule)) &&
  (!list.starts_at || new Date(list.starts_at).getTime() <= now) &&
  (!list.ends_at || new Date(list.ends_at).getTime() > now)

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

  const running = useMemo(() => {
    const now = Date.now()
    return (price_lists ?? []).filter((list) => isRunningForEveryone(list, now))
  }, [price_lists])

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

  const productVariants = (variants ?? []) as FactVariant[]
  const read = readCurrency(productVariants, store?.supported_currencies)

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
    sales,
    cover,
    isPending: variantsPending || storePending,
  }
}
