/**
 * Pagly: the products the store's free shipping leaves out (Settings ›
 * Envíos, the merchant's pick 2026-12-13). They don't count toward a
 * "free over an amount" threshold, so free shipping looks at the rest of the
 * cart (`getShippableItemTotal`). The cart still has one shipping method:
 * when the rest reaches the amount, they ship free with it.
 *
 * The store keeps its free shipping in its metadata under `free_shipping`
 * (`{ amount, currency_code, except_product_ids }`), written by the admin's
 * free shipping save; this reads only the ids.
 */

/** The fields `getFreeShippingExcludedProductIds` reads, from a `store` query. */
export const freeShippingStoreFields = ["id", "metadata"]

/** The `store` read takes two at most: enough to tell one store from several. */
export const freeShippingStorePagination = { take: 2, skip: 0 }

type StoreRow = { id?: string; metadata?: unknown } | null

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The ids of the products the store's free shipping leaves out, from a
 * `store` read with `freeShippingStoreFields`. None when the read isn't
 * exactly one store: a scope that sees several (the platform's) can't tell
 * whose exceptions a cart follows.
 */
export const getFreeShippingExcludedProductIds = (
  stores: StoreRow[] | null | undefined
): string[] => {
  if (stores?.length !== 1) {
    return []
  }

  const metadata = stores[0]?.metadata
  const rule = isRecord(metadata) ? metadata.free_shipping : null
  const ids = isRecord(rule) ? rule.except_product_ids : null

  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string" && id !== "")
    : []
}
