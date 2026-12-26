import { ReactNode } from "react"
import { Filter } from ".."
import { ListChips, ListToolbar } from "../../list-toolbar"
import { useDataTableFilter } from "../data-table-filter"
import { DataTableOrderBy, DataTableOrderByKey } from "../data-table-order-by"
import { DataTableSearch } from "../data-table-search"

export interface DataTableQueryProps<TData> {
  search?: boolean | "autofocus"
  /** Pagly: what the search box says while empty ("Buscar moneda"). */
  searchPlaceholder?: string
  orderBy?: DataTableOrderByKey<TData>[]
  filters?: Filter[]
  prefix?: string
  /** Pagly: tabs of a list inside a card, before the search. */
  tabs?: ReactNode
}

export const DataTableQuery = <TData,>({
  search,
  searchPlaceholder,
  orderBy,
  filters,
  prefix,
  tabs,
}: DataTableQueryProps<TData>) => {
  const { menu, chips } = useDataTableFilter({ filters, prefix })
  const hasButtons = Boolean(menu || orderBy)

  if (!search && !tabs && !hasButtons && !chips) {
    return null
  }

  return (
    <>
      <ListToolbar
        lead={tabs}
        search={
          search && (
            <DataTableSearch
              prefix={prefix}
              placeholder={searchPlaceholder}
              autofocus={search === "autofocus"}
            />
          )
        }
      >
        {hasButtons && (
          <>
            {menu}
            {orderBy && <DataTableOrderBy keys={orderBy} prefix={prefix} />}
          </>
        )}
      </ListToolbar>
      {chips && <ListChips>{chips}</ListChips>}
    </>
  )
}
