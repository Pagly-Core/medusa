import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table"
import { useCallback, useMemo, useState } from "react"

import { listFilter, type ListBulkResource, type ListBulkSelection, type ListFilter } from "./list-bulk"

/**
 * Pagly: what is ticked in a paged list. `ids` are rows ticked one by one or
 * a page at a time, kept while the merchant pages, sorts and filters. `all`
 * is every row a filter finds, on every page, but the ones unticked: it
 * holds the filter it was taken with, and lets go when the filter changes,
 * since the merchant agreed to another count.
 */
export type ListSelection =
  | { mode: "ids"; ids: string[] }
  | { mode: "all"; filter: string; except: string[] }

export const NOTHING_SELECTED: ListSelection = { mode: "ids", ids: [] }

export const allSelected = (filter: string): ListSelection => ({
  mode: "all",
  filter,
  except: [],
})

/** The rows as the table has them after a click, with what the other pages keep. */
export const pickRows = (
  selection: ListSelection,
  next: RowSelectionState,
  page: string[]
): ListSelection => {
  if (selection.mode === "ids") {
    return { mode: "ids", ids: Object.keys(next).filter((id) => next[id]) }
  }
  const others = selection.except.filter((id) => !page.includes(id))

  return { ...selection, except: [...others, ...page.filter((id) => !next[id])] }
}

/** The ticked rows, as the table draws the page. */
export const rowsOf = (
  selection: ListSelection,
  page: string[]
): RowSelectionState => {
  const ids =
    selection.mode === "ids"
      ? selection.ids
      : page.filter((id) => !selection.except.includes(id))

  return Object.fromEntries(ids.map((id) => [id, true]))
}

/** How many rows are ticked, of the ones the filter finds. */
export const selectedCount = (selection: ListSelection, total: number) =>
  selection.mode === "ids"
    ? selection.ids.length
    : Math.max(0, total - selection.except.length)

/** The selection under the list's current filter. */
export const selectionFor = (
  selection: ListSelection,
  filter: string
): ListSelection =>
  selection.mode === "all" && selection.filter !== filter
    ? NOTHING_SELECTED
    : selection

/** The selection without a row that is gone, whether it was ticked or not. */
export const without = (
  selection: ListSelection,
  gone: string
): ListSelection =>
  selection.mode === "ids"
    ? { ...selection, ids: selection.ids.filter((id) => id !== gone) }
    : { ...selection, except: selection.except.filter((id) => id !== gone) }

/** The selection as a bulk change takes it, or null with nothing ticked. */
export const listBulkSelection = (
  selection: ListSelection,
  resource: ListBulkResource,
  filter: ListFilter,
  count: number
): ListBulkSelection | null => {
  if (!count) {
    return null
  }
  if (selection.mode === "ids") {
    return { resource, ids: selection.ids }
  }
  return selection.except.length
    ? { resource, filter, except: selection.except }
    : { resource, filter }
}

/** The selection of one of the admin's lists, from the query it is read with. */
export const useListSelection = ({
  resource,
  query,
  total,
  page,
}: {
  resource: ListBulkResource
  query: object
  /** Every row the filters find. */
  total: number
  /** The ids of the page shown. */
  page: string[]
}) => {
  const [kept, setKept] = useState<ListSelection>(NOTHING_SELECTED)
  const key = JSON.stringify(listFilter(query))
  const pageKey = page.join()

  const current = selectionFor(kept, key)
  if (current !== kept) {
    // Let go for good: coming back to the old filter must not tick its rows again.
    setKept(current)
  }
  const rows = useMemo(
    () => rowsOf(current, pageKey ? pageKey.split(",") : []),
    [current, pageKey]
  )

  // An unticked row someone else deleted is still an exception here: never say less than the page shows ticked.
  const count = Math.max(
    selectedCount(current, total),
    current.mode === "all" ? Object.keys(rows).length : 0
  )

  /** Drops a row deleted from its own menu. Stable: the columns are made with it. */
  const forget = useCallback(
    (id: string) => setKept((previous) => without(previous, id)),
    []
  )

  const onRowsChange: OnChangeFn<RowSelectionState> = (updater) =>
    setKept((previous) => {
      const selection = selectionFor(previous, key)
      const next =
        typeof updater === "function"
          ? updater(rowsOf(selection, page))
          : updater
      const picked = pickRows(selection, next, page)
      // With every row unticked there is no "all" left, or a new row would come ticked by itself.
      return selectedCount(picked, total) ? picked : NOTHING_SELECTED
    })

  return {
    rows,
    onRowsChange,
    count,
    all: current.mode === "all",
    selection: useMemo(
      () => listBulkSelection(current, resource, JSON.parse(key), count),
      [current, resource, key, count]
    ),
    selectAll: () => setKept(allSelected(key)),
    clear: () => setKept(NOTHING_SELECTED),
    forget,
  }
}

export type UsedListSelection = ReturnType<typeof useListSelection>
