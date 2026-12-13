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

type StoreRow = { id?: string; metadata?: Record<string, unknown> | null } | null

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

  const rule = isRecord(stores[0]?.metadata)
    ? stores[0]!.metadata!.free_shipping
    : null
  const ids = isRecord(rule) ? rule.except_product_ids : null

  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string" && id !== "")
    : []
}
