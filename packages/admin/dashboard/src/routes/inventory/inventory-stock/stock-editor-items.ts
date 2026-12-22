import type { HttpTypes } from "@medusajs/types"
import type { ListBulkSelection } from "../../../lib/list-bulk"
export const loadStockEditorItems = async (_s: ListBulkSelection): Promise<HttpTypes.AdminInventoryItem[]> => []
export const stockEditorPath = (_s: ListBulkSelection) => ""
export const readStockEditor = (_p: URLSearchParams): ListBulkSelection | null | undefined => undefined
