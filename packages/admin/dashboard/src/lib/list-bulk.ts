import type { ComponentType } from "react"

export const LIST_BULK_KEY = "__paglyListBulk"
export type ListBulkResource = "product" | "inventory_item"
export type ListFilter = Record<string, unknown>
export type ListBulkSelection = { resource: ListBulkResource; ids: string[] } | { resource: ListBulkResource; filter: ListFilter; except?: string[] }
export type ListBulkActionsProps = { resource: ListBulkResource; selection: ListBulkSelection; count: number; clear: () => void }
export type ListBulk = { Actions: ComponentType<ListBulkActionsProps>; Progress: ComponentType<{ resource: ListBulkResource }> }
export const registeredListBulk = (): ListBulk | undefined => undefined
export const listFilter = (_q: Record<string, unknown>): ListFilter => ({})
