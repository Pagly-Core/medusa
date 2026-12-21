import { useInventoryItems } from "../../../../hooks/api/inventory"
import { LOW_STOCK } from "../../../../lib/stock-levels"

export { LOW_STOCK }

/**
 * The cards and tabs read every item's quantities in one call; a store with
 * more items than this sees the list without them.
 */
export const STATS_LIMIT = 500

export type StockBucket = "all" | "stocked" | "low" | "out"

export type StatItem = {
  id: string
  stocked_quantity?: number | null
  reserved_quantity?: number | null
  variants?: { id: string; product_id?: string | null }[] | null
}

export const bucketOf = (item: StatItem): Exclude<StockBucket, "all"> => {
  const stocked = item.stocked_quantity ?? 0
  return stocked <= 0 ? "out" : stocked <= LOW_STOCK ? "low" : "stocked"
}

/** What the cards over the list say, and which items each tab holds. */
export const inventoryStats = (items: StatItem[]) => {
  const ids: Record<StockBucket, string[]> = {
    all: [],
    stocked: [],
    low: [],
    out: [],
  }
  let units = 0
  let reserved = 0
  const products = new Set<string>()
  const variants = new Set<string>()

  for (const item of items) {
    units += Math.max(0, item.stocked_quantity ?? 0)
    reserved += Math.max(0, item.reserved_quantity ?? 0)
    for (const v of item.variants ?? []) {
      variants.add(v.id)
      if (v.product_id) products.add(v.product_id)
    }
    const bucket = bucketOf(item)
    ids.all.push(item.id)
    ids[bucket].push(item.id)
    // A low item is still in stock: the Con stock tab counts it too.
    if (bucket === "low") ids.stocked.push(item.id)
  }

  return {
    units,
    reserved,
    products: products.size,
    variants: variants.size,
    ids,
    counts: {
      all: ids.all.length,
      stocked: ids.stocked.length,
      low: ids.low.length,
      out: ids.out.length,
    },
  }
}

export type InventoryStats = ReturnType<typeof inventoryStats>

/** `enabled: false` asks nothing and reads as no stats (the configurable table has none). */
export const useInventoryStats = ({
  enabled = true,
}: { enabled?: boolean } = {}) => {
  const { inventory_items, count, isPending } = useInventoryItems(
    {
      limit: STATS_LIMIT,
      fields:
        "id,stocked_quantity,reserved_quantity,variants.id,variants.product_id",
    },
    { enabled }
  )
  if (isPending || !inventory_items || (count ?? 0) > STATS_LIMIT) {
    return null
  }
  return inventoryStats(inventory_items as StatItem[])
}
