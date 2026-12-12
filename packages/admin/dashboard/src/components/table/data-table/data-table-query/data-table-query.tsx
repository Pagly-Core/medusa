import { ReactNode } from "react"
import { Filter } from ".."
import { DataTableFilter } from "../data-table-filter"
import { DataTableOrderBy, DataTableOrderByKey } from "../data-table-order-by"
import { DataTableSearch } from "../data-table-search"

export interface DataTableQueryProps<TData> {
  search?: boolean | "autofocus"
  /** Pagly: what the search box says while empty ("Buscar moneda"). */
  searchPlaceholder?: string
  orderBy?: DataTableOrderByKey<TData>[]
  filters?: Filter[]
  prefix?: string
  /** Pagly: segmented tabs on the left; search, Filtros and sort move right. */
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
  if (tabs) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-3">
        {tabs}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-x-2.5">
          {search && (
            <div className="w-full max-w-[200px]">
              <DataTableSearch
                prefix={prefix}
                placeholder={searchPlaceholder}
                autofocus={search === "autofocus"}
              />
            </div>
          )}
          {filters && filters.length > 0 && (
            <DataTableFilter filters={filters} prefix={prefix} compact />
          )}
          {orderBy && (
            <DataTableOrderBy keys={orderBy} prefix={prefix} compact />
          )}
        </div>
      </div>
    )
  }

  return (
    (search || orderBy || filters || prefix) && (
      <div className="flex items-start justify-between gap-x-4 px-6 py-4">
        <div className="w-full max-w-[60%]">
          {filters && filters.length > 0 && (
            <DataTableFilter filters={filters} prefix={prefix} />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-x-2">
          {search && (
            <DataTableSearch
              prefix={prefix}
              placeholder={searchPlaceholder}
              autofocus={search === "autofocus"}
            />
          )}
          {orderBy && <DataTableOrderBy keys={orderBy} prefix={prefix} />}
        </div>
      </div>
    )
  )
}
