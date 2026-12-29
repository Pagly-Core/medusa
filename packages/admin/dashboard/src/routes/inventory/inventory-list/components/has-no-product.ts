import { AdminInventoryItem } from "@medusajs/types"

/** Stock no variant sells, left behind by an integration or the assistant. */
export const hasNoProduct = (item: AdminInventoryItem) =>
  !(item as { variants?: unknown[] }).variants?.length
