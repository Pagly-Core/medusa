import { Container } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Outlet } from "react-router-dom"

import { HttpTypes } from "@medusajs/types"
import { SegmentTab } from "../../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../../components/table/data-table"
import { SelectionBar } from "../../../../../components/table/selection-bar"
import { useProducts } from "../../../../../hooks/api/products"
import { useStore } from "../../../../../hooks/api/store"
import { useProductTableFilters } from "../../../../../hooks/table/filters/use-product-table-filters"
import { useProductTableQuery } from "../../../../../hooks/table/query/use-product-table-query"
import { useDataTable } from "../../../../../hooks/use-data-table"
import { registeredListBulk } from "../../../../../lib/list-bulk"
import { useListSelection } from "../../../../../lib/list-selection"
import { listFields } from "../../list-fields"
import { useProductListColumns } from "./product-list-columns"

const PAGE_SIZE = 20

/** The status tabs, in the Figma's order. Each count is one light read. */
const TABS = ["all", "published", "draft"] as const

/** The status counts: the tabs' and the ones under the page's name. */
export const useStatusCounts = () => {
  const base = { limit: 1, fields: "id", is_giftcard: false }
  const all = useProducts(base)
  const published = useProducts({ ...base, status: ["published"] } as any)
  const draft = useProducts({ ...base, status: ["draft"] } as any)
  return { all: all.count, published: published.count, draft: draft.count }
}

/** The page header's tabs. */
export const useProductListTabs = (
  counts: ReturnType<typeof useStatusCounts>
): SegmentTab[] => {
  const { t } = useTranslation()
  return TABS.map((value) => ({
    value,
    label: t(`products.list.tabs.${value}`),
    count: counts[value],
  }))
}

export const ProductListTable = () => {
  const { t } = useTranslation()

  const { searchParams, raw } = useProductTableQuery({ pageSize: PAGE_SIZE })
  const { products, count, isLoading, isPlaceholderData, isError, error } = useProducts(
    {
      ...searchParams,
      fields: listFields(),
      is_giftcard: false,
    },
    // The loader prefetched this same query (list-fields.ts).
    { placeholderData: keepPreviousData }
  )

  const { store } = useStore()
  const currency =
    store?.supported_currencies?.find((c) => c.is_default)?.currency_code ??
    store?.supported_currencies?.[0]?.currency_code ??
    ""

  // The page header's tabs stand for the status filter, so it leaves the filter menu.
  const filters = useProductTableFilters().filter((f) => f.key !== "status")
  // The plugin's bulk actions: without them there is nothing to tick rows for.
  const bulk = registeredListBulk()
  const ticked = useListSelection({
    resource: "product",
    query: searchParams,
    total: count ?? 0,
    page: (products ?? []).map((product) => product.id),
  })
  const columns = useProductListColumns(currency, {
    selectable: !!bulk,
    onDeleted: ticked.forget,
  })
  const selecting = !!bulk && !!ticked.selection

  const { table } = useDataTable({
    data: (products ?? []) as HttpTypes.AdminProduct[],
    columns,
    count,
    enablePagination: true,
    pageSize: PAGE_SIZE,
    getRowId: (row) => row.id,
    enableRowSelection: !!bulk,
    rowSelection: { state: ticked.rows, updater: ticked.onRowsChange },
    meta: { selecting },
  })

  if (isError) {
    throw error
  }

  // Pagly: the page header (product-list.tsx) holds the title, the actions and the tabs.
  return (
    <>
      {bulk && <bulk.Progress resource="product" />}
      <Container className="divide-y overflow-hidden p-0">
        <_DataTable
          table={table}
          columns={columns}
          count={count}
          pageSize={PAGE_SIZE}
          filters={filters}
          search
          pagination
          isLoading={isLoading}
          queryObject={raw}
          hideHeader={selecting}
          selectionBar={
            bulk && ticked.selection ? (
              <SelectionBar
                resource="product"
                count={ticked.count}
                total={count ?? 0}
                all={ticked.all}
                page={
                  table.getIsSomePageRowsSelected()
                    ? "indeterminate"
                    : table.getIsAllPageRowsSelected()
                }
                onTogglePage={(value) => table.toggleAllPageRowsSelected(value)}
                onSelectAll={isPlaceholderData ? undefined : ticked.selectAll}
                onClear={ticked.clear}
              >
                <bulk.Actions
                  resource="product"
                  selection={ticked.selection}
                  count={ticked.count}
                  clear={ticked.clear}
                />
              </SelectionBar>
            ) : undefined
          }
          navigateTo={(row) => `${row.original.id}`}
          orderBy={[
            { key: "title", label: t("fields.title") },
            { key: "created_at", label: t("fields.createdAt") },
            { key: "updated_at", label: t("fields.updatedAt") },
          ]}
          noRecords={{
            kind: "products",
            action: {
              to: "create",
              label: t("emptyStates.products.action"),
            },
          }}
        />
      </Container>
      <Outlet />
    </>
  )
}
