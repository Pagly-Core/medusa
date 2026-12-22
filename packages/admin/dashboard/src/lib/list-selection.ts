import type { RowSelectionState } from "@tanstack/react-table"
import type { ListBulkResource, ListBulkSelection, ListFilter } from "./list-bulk"

export type ListSelection = { mode: "ids"; ids: string[] } | { mode: "all"; filter: string; except: string[] }
export const NOTHING_SELECTED: ListSelection = { mode: "ids", ids: [] }
export const allSelected = (filter: string): ListSelection => ({ mode: "all", filter, except: [] })
export const pickRows = (s: ListSelection, _n: RowSelectionState, _p: string[]): ListSelection => s
export const rowsOf = (_s: ListSelection, _p: string[]): RowSelectionState => ({})
export const selectedCount = (_s: ListSelection, _t: number) => -1
export const selectionFor = (s: ListSelection, _f: string): ListSelection => s
export const listBulkSelection = (_s: ListSelection, _r: ListBulkResource, _f: ListFilter, _t: number): ListBulkSelection | null => null
