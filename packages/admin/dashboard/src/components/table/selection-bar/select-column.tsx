import { Checkbox } from "@medusajs/ui"
import { ColumnDef } from "@tanstack/react-table"
import { TFunction } from "i18next"

import { SELECT_PAGE } from "./selection-bar"

/** What the table tells its columns: whether the selection bar is up, with the page's checkbox in it. */
export type SelectionMeta = { selecting?: boolean }

/**
 * Pagly: the checkboxes of a list that can be ticked. The heading's takes
 * the page, until the selection bar is up and has it.
 */
export const selectColumn = <TData,>(
  t: TFunction,
  title: (row: TData) => string
): ColumnDef<TData, any> => ({
  id: "select",
  header: ({ table }) =>
    (table.options.meta as SelectionMeta | undefined)?.selecting ? null : (
      <Checkbox
        {...{ [SELECT_PAGE]: "" }}
        aria-label={t("listSelection.page")}
        checked={
          table.getIsSomePageRowsSelected()
            ? "indeterminate"
            : table.getIsAllPageRowsSelected()
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
      />
    ),
  cell: ({ row }) => (
    <Checkbox
      aria-label={t("listSelection.row", { formatted: title(row.original) })}
      checked={row.getIsSelected()}
      onCheckedChange={(value) => row.toggleSelected(!!value)}
      onClick={(event) => event.stopPropagation()}
    />
  ),
})
