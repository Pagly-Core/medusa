import type { HttpTypes } from "@medusajs/types"

import { sdk } from "../../../lib/client"
import type { ListBulkSelection } from "../../../lib/list-bulk"
import { INVENTORY_ITEM_IDS_KEY } from "../common/constants"

/** Most items the editor draws at once; past it, the bulk change does the work. */
export const STOCK_EDITOR_MAX = 500

/** Items one read asks for: their ids stay well under an address's 8 KB. */
const PAGE = 100

/** The parameter with the key a selection is kept under. */
const KEY_PARAM = "s"

const storageKey = (key: string) => `pagly:stock-editor:${key}`

/**
 * Pagly: the editor's address for a selection. The ids stay in the tab's
 * storage, under a key: hundreds of them would not fit in an address. The
 * list's own parameters stay: it is still there under the editor.
 */
export const stockEditorPath = (
  selection: ListBulkSelection,
  list: URLSearchParams = new URLSearchParams()
) => {
  const key = Math.random().toString(36).slice(2, 10)
  sessionStorage.setItem(storageKey(key), JSON.stringify(selection))

  const params = new URLSearchParams(list)
  params.delete(INVENTORY_ITEM_IDS_KEY)
  params.set(KEY_PARAM, key)

  return `stock?${params}`
}

/**
 * The selection an address opens the editor with: undefined when it names
 * none, null when the tab that kept it is gone.
 */
export const readStockEditor = (
  params: URLSearchParams
): ListBulkSelection | null | undefined => {
  const key = params.get(KEY_PARAM)
  if (key) {
    const kept = sessionStorage.getItem(storageKey(key))
    return kept ? (JSON.parse(kept) as ListBulkSelection) : null
  }
  const ids = params.get(INVENTORY_ITEM_IDS_KEY)?.split(",").filter(Boolean)

  return ids?.length ? { resource: "inventory_item", ids } : undefined
}

/** Every item of a selection, past the list's own page of 20. */
export const loadStockEditorItems = async (
  selection: ListBulkSelection
): Promise<HttpTypes.AdminInventoryItem[]> => {
  if ("ids" in selection) {
    const parts: string[][] = []
    for (let index = 0; index < selection.ids.length; index += PAGE) {
      parts.push(selection.ids.slice(index, index + PAGE))
    }
    const pages = await Promise.all(
      parts.map((id) => sdk.admin.inventoryItem.list({ id, limit: id.length }))
    )
    const byId = new Map(
      pages.flatMap((page) => page.inventory_items).map((item) => [item.id, item])
    )
    return selection.ids.flatMap((id) => byId.get(id) ?? [])
  }

  const read = (offset: number) =>
    sdk.admin.inventoryItem.list({
      ...(selection.filter as HttpTypes.AdminInventoryItemsParams),
      limit: PAGE,
      offset,
      order: "id",
    })
  const first = await read(0)
  const offsets: number[] = []
  for (let offset = PAGE; offset < first.count; offset += PAGE) {
    offsets.push(offset)
  }
  const pages = [first, ...(await Promise.all(offsets.map(read)))]
  const except = new Set(selection.except)

  return pages.flatMap((page) => page.inventory_items).filter((item) => !except.has(item.id))
}
