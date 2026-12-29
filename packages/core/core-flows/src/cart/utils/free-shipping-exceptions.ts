import { combinesWithFreeShipping } from "@medusajs/framework/utils"
import { getShippableItemTotal } from "./shippable-item-total"

/**
 * Pagly: the products the store's free shipping leaves out (Settings ›
 * Envíos, the merchant's pick 2026-12-13). They don't count toward a
 * "free over an amount" threshold, so free shipping looks at the rest of the
 * cart (`getShippableItemTotal`). The cart still has one shipping method:
 * when the rest reaches the amount, they ship free with it.
 *
 * The store keeps its free shipping in its metadata under `free_shipping`
 * (`{ amount, currency_code, except_product_ids, combines_with }`), written by
 * the admin's free shipping save.
 */

/** The fields `getFreeShippingExcludedProductIds` reads, from a `store` query. */
export const freeShippingStoreFields = ["id", "metadata"]

/** The `store` read takes two at most: enough to tell one store from several. */
export const freeShippingStorePagination = { take: 2, skip: 0 }

type StoreRow = { id?: string; metadata?: unknown } | null

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The store's free shipping, from a `store` read with
 * `freeShippingStoreFields`. None when the read isn't exactly one store: a
 * scope that sees several (the platform's) can't tell whose rule a cart
 * follows.
 */
const getFreeShippingRule = (
  stores: StoreRow[] | null | undefined
): Record<string, unknown> | null => {
  const metadata = stores?.length === 1 ? stores[0]?.metadata : null
  const rule = isRecord(metadata) ? metadata.free_shipping : null

  return isRecord(rule) ? rule : null
}

/** The ids of the products the store's free shipping leaves out. */
export const getFreeShippingExcludedProductIds = (
  stores: StoreRow[] | null | undefined
): string[] => {
  const ids = getFreeShippingRule(stores)?.except_product_ids

  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string" && id !== "")
    : []
}

/** The cart fields `allowsFreeShipping` reads. The store's free shipping bar reads the same. */
export const cartFieldsForFreeShipping = [
  "items.adjustments.code",
  "promotions.code",
  "promotions.type",
  "promotions.is_automatic",
  "promotions.metadata",
  "promotions.application_method.target_type",
]

/**
 * Whether the cart's discounts and the store's free shipping combine
 * (`combinesWithFreeShipping`).
 */
export const allowsFreeShipping = (
  cart: Parameters<typeof combinesWithFreeShipping>[0],
  stores: StoreRow[] | null | undefined
): boolean =>
  combinesWithFreeShipping(cart, getFreeShippingRule(stores)?.combines_with)

/**
 * The total a "free over an amount" threshold is held to: what ships, or
 * nothing while the cart's discounts don't combine with free shipping, so the
 * delivery costs what it does below every amount.
 */
export const getFreeShippingItemTotal = (
  cart: Parameters<typeof combinesWithFreeShipping>[0] & { items?: Parameters<typeof getShippableItemTotal>[0] },
  deliveryProfileIds: readonly string[],
  stores: StoreRow[] | null | undefined
): number =>
  allowsFreeShipping(cart, stores)
    ? getShippableItemTotal(
        cart.items,
        deliveryProfileIds,
        getFreeShippingExcludedProductIds(stores)
      )
    : 0
