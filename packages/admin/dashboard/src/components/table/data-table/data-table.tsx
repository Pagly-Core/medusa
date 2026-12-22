import { clx } from "@medusajs/ui"
import { ComponentProps, memo, ReactNode } from "react"
import { NoRecords } from "../../common/empty-table-content"
import { TableSkeleton } from "../../common/skeleton"
import { DataTableQuery, DataTableQueryProps } from "./data-table-query"
import { DataTableRoot, DataTableRootProps } from "./data-table-root"

interface DataTableProps<TData>
  extends Omit<DataTableRootProps<TData>, "noResults">,
    DataTableQueryProps<TData> {
  isLoading?: boolean
  pageSize: number
  /** Pagly: the bar over the rows while some are ticked (components/table/selection-bar). */
  selectionBar?: ReactNode
  queryObject?: Record<string, any>
  noRecords?: Pick<
    ComponentProps<typeof NoRecords>,
    "title" | "message" | "kind" | "action"
  >
}

// Maybe we should use the memoized version of DataTableRoot
// const MemoizedDataTableRoot = memo(DataTableRoot) as typeof DataTableRoot
const MemoizedDataTableQuery = memo(DataTableQuery) as typeof DataTableQuery

/**
 * @deprecated Use the DataTable component from "/components/data-table" instead
 */
export const _DataTable = <TData,>({
  table,
  columns,
  pagination,
  navigateTo,
  commands,
  count = 0,
  search = false,
  searchPlaceholder,
  orderBy,
  filters,
  prefix,
  tabs,
  queryObject = {},
  pageSize,
  isLoading = false,
  noHeader = false,
  hideHeader = false,
  selectionBar,
  layout = "fit",
  noRecords: noRecordsProps = {},
}: DataTableProps<TData>) => {
  if (isLoading) {
    return (
      <TableSkeleton
        layout={layout}
        rowCount={pageSize}
        search={!!search}
        filters={!!filters?.length}
        orderBy={!!orderBy?.length}
        pagination={!!pagination}
      />
    )
  }

  const noQuery =
    Object.values(queryObject).filter((v) => Boolean(v)).length === 0
  const noResults = !isLoading && count === 0 && !noQuery
  const noRecords = !isLoading && count === 0 && noQuery

  if (noRecords) {
    return (
      <NoRecords
        className={clx({
          "flex h-full flex-col overflow-hidden": layout === "fill",
        })}
        {...noRecordsProps}
      />
    )
  }

  return (
    <div
      className={clx("divide-y", {
        "flex h-full flex-col overflow-hidden": layout === "fill",
      })}
    >
      <MemoizedDataTableQuery
        search={search}
        searchPlaceholder={searchPlaceholder}
        orderBy={orderBy}
        filters={filters}
        prefix={prefix}
        tabs={tabs}
      />
      {selectionBar}
      <DataTableRoot
        table={table}
        count={count}
        columns={columns}
        pagination
        navigateTo={navigateTo}
        commands={commands}
        noResults={noResults}
        noHeader={noHeader}
        hideHeader={hideHeader}
        layout={layout}
      />
    </div>
  )
}
