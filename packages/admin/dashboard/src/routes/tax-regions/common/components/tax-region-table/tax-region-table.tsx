import { HttpTypes } from "@medusajs/types"
import { Button } from "@medusajs/ui"
import { Table } from "@tanstack/react-table"
import { ComponentProps, ReactNode } from "react"
import { Link } from "react-router-dom"
import {
  NoRecords,
  NoResults,
} from "../../../../../components/common/empty-table-content"
import { TableFooterSkeleton } from "../../../../../components/common/skeleton"
import { LocalizedTablePagination } from "../../../../../components/localization/localized-table-pagination"
import { DataTableOrderBy } from "../../../../../components/table/data-table/data-table-order-by"
import { ListToolbar } from "../../../../../components/table/list-toolbar"
import { TaxRegionCard } from "../tax-region-card"

type TaxRegionTableProps = {
  variant?: "country" | "province"
  isPending: boolean
  queryObject: Record<string, any>
  count?: number
  table: Table<HttpTypes.AdminTaxRegion>
  /** Pagly: a list page offers Create in its page header instead. */
  action?: { label: string; to: string }
  prefix?: string
  children?: ReactNode
  /** Pagly: the list page passes its kind; detail sections keep the plain block. */
  noRecords?: ComponentProps<typeof NoRecords>
}

export const TaxRegionTable = ({
  variant = "country",
  isPending,
  action,
  count = 0,
  table,
  queryObject,
  prefix,
  children,
  noRecords: noRecordsProps,
}: TaxRegionTableProps) => {
  if (isPending) {
    return (
      <div className="flex flex-col divide-y">
        {Array.from({ length: 3 }).map((_, index) => {
          return (
            <div
              key={index}
              className="bg-ui-bg-field-component h-[52px] w-full animate-pulse"
            />
          )
        })}
        <TableFooterSkeleton layout="fit" />
      </div>
    )
  }

  const noQuery =
    Object.values(queryObject).filter((v) => Boolean(v)).length === 0
  const noResults = !isPending && count === 0 && !noQuery
  const noRecords = !isPending && count === 0 && noQuery

  const { pageIndex, pageSize } = table.getState().pagination
  // Pagly: the list page has its name and its button in the page header.
  const hasHeading = Boolean(children) || Boolean(action)

  return (
    <div className="flex flex-col divide-y">
      {hasHeading && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-6 py-4">
          <div>{children}</div>
          {action && (
            <Button size="small" variant="secondary" asChild>
              <Link to={action.to}>{action.label}</Link>
            </Button>
          )}
        </div>
      )}
      {/* No search box yet: tax regions are found by country_code, not by the
          country's name. */}
      {!noRecords && (
        <ListToolbar>
          <DataTableOrderBy
            keys={["updated_at", "created_at"] as any}
            prefix={prefix}
          />
        </ListToolbar>
      )}
      {noResults && <NoResults />}
      {noRecords && <NoRecords {...noRecordsProps} />}
      {!noRecords && !noResults
        ? !isPending
          ? table.getRowModel().rows.map((row) => {
              return (
                <TaxRegionCard
                  variant={variant}
                  key={row.id}
                  taxRegion={row.original}
                  role="row"
                  aria-rowindex={row.index}
                />
              )
            })
          : Array.from({ length: 3 }).map((_, index) => {
              return (
                <div
                  key={index}
                  className="bg-ui-bg-field-component h-[60px] w-full animate-pulse"
                />
              )
            })
        : null}
      {!noRecords && (
        <LocalizedTablePagination
          prefix={prefix}
          canNextPage={table.getCanNextPage()}
          canPreviousPage={table.getCanPreviousPage()}
          count={count}
          nextPage={table.nextPage}
          previousPage={table.previousPage}
          pageCount={table.getPageCount()}
          pageIndex={pageIndex}
          pageSize={pageSize}
        />
      )}
    </div>
  )
}
