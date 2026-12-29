import { Button, Container } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"
import {
  SegmentTab,
  StatCards,
  tabIds,
  TAB_ID_BUDGET,
} from "../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../components/table/data-table"
import { SelectionBar } from "../../../../components/table/selection-bar"
import { useInventoryItems } from "../../../../hooks/api/inventory"
import { useDataTable } from "../../../../hooks/use-data-table"
import { registeredListBulk } from "../../../../lib/list-bulk"
import { useListSelection } from "../../../../lib/list-selection"
import { LOW_STOCK } from "../../../../lib/stock-levels"
import {
  STOCK_EDITOR_MAX,
  stockEditorPath,
} from "../../inventory-stock/stock-editor-items"
import {
  InventoryStats,
  StockBucket,
  useInventoryStats,
} from "./inventory-stats"
import {
  INVENTORY_LIST_FIELDS,
  useInventoryTableColumns,
} from "./use-inventory-table-columns"
import { useInventoryTableFilters } from "./use-inventory-table-filters"
import { useInventoryTableQuery } from "./use-inventory-table-query"

const PAGE_SIZE = 20

/** Pagly: the figures and the list. The title, actions and stock tabs are the page header's (inventory-list.tsx). */
export const InventoryListTable = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const { searchParams, raw } = useInventoryTableQuery({
    pageSize: PAGE_SIZE,
  })
  const stats = useInventoryStats()
  const [params] = useSearchParams()
  const asked = params.get("stock")
  const bucket: StockBucket =
    asked === "stocked" || asked === "low" || asked === "out" ? asked : "all"
  // Pagly: a stock tab narrows the list to its items (the API has no stock filter).
  const bucketIds =
    stats && bucket !== "all"
      ? tabIds(stats.ids[bucket]) ?? undefined
      : undefined

  const query = { ...searchParams, ...(bucketIds ? { id: bucketIds } : {}) }

  const {
    inventory_items,
    count,
    isPending: isLoading,
    isPlaceholderData,
    isError,
    error,
  } = useInventoryItems(
    { ...query, fields: INVENTORY_LIST_FIELDS },
    // Pagly: paging keeps the page, and the selection bar over it, until the next one is in.
    { placeholderData: keepPreviousData }
  )

  const filters = useInventoryTableFilters()
  const bulk = registeredListBulk()
  const ticked = useListSelection({
    resource: "inventory_item",
    query,
    total: count ?? 0,
    page: (inventory_items ?? []).map((item) => item.id),
  })

  const columns = useInventoryTableColumns({ onDeleted: ticked.forget })

  // The stock editor opens over the list: once it saves, its rows are done with.
  const { state, key, pathname } = useLocation()
  const from = useRef(pathname)
  const { clear } = ticked
  const saved = !!(state as { isSubmitSuccessful?: boolean } | null)
    ?.isSubmitSuccessful
  useEffect(() => {
    if (saved && from.current.endsWith("/stock")) {
      clear()
    }
    from.current = pathname
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, key])

  // Without the plugin the editor is all there is to do, and it takes so many.
  const takesAll =
    !isPlaceholderData && (!!bulk || (count ?? 0) <= STOCK_EDITOR_MAX)

  const { table } = useDataTable({
    data: inventory_items,
    columns,
    count,
    enablePagination: true,
    getRowId: (row) => row.id,
    pageSize: PAGE_SIZE,
    enableRowSelection: true,
    rowSelection: {
      state: ticked.rows,
      updater: ticked.onRowsChange,
    },
    meta: { selecting: !!ticked.selection },
  })

  if (isError) {
    throw error
  }

  return (
    <div className="flex flex-col gap-y-5">
      {stats && (
        <StatCards
          cards={[
            {
              label: t("inventory.list.stats.units"),
              value: stats.units,
              hint: [
                t("products.list.productCount", { count: stats.products }),
                t("products.variantCount", { count: stats.variants }),
              ].join(" · "),
            },
            {
              label: t("inventory.list.stats.reserved"),
              value: stats.reserved,
              hint: t("inventory.list.stats.reservedHint"),
            },
            {
              label: t("inventory.list.low"),
              value: stats.counts.low,
              hint: t("inventory.list.stats.lowHint", { count: LOW_STOCK }),
              dot: "amber",
            },
            {
              label: t("inventory.list.out"),
              value: stats.counts.out,
              hint: t("inventory.list.stats.outHint"),
              dot: "red",
            },
          ]}
        />
      )}
      {bulk && <bulk.Progress resource="inventory_item" />}
      <Container className="divide-y overflow-hidden p-0">
        <_DataTable
          noRecords={{
            kind: "inventory",
            // Pagly: stock comes with its product.
            action: {
              to: "/products/create",
              label: t("emptyStates.products.action"),
            },
          }}
          table={table}
          columns={columns}
          pageSize={PAGE_SIZE}
          count={count}
          isLoading={isLoading}
          pagination
          search
          filters={filters}
          queryObject={{ ...raw, stock: bucketIds ? bucket : undefined }}
          orderBy={[
            { key: "title", label: t("fields.title") },
            { key: "sku", label: t("fields.sku") },
            { key: "stocked_quantity", label: t("fields.inStock") },
            { key: "reserved_quantity", label: t("inventory.reserved") },
          ]}
          navigateTo={(row) => `${row.id}`}
          hideHeader={!!ticked.selection}
          selectionBar={
            ticked.selection ? (
              <SelectionBar
                resource="inventory_item"
                count={ticked.count}
                total={count ?? 0}
                all={ticked.all}
                page={
                  table.getIsSomePageRowsSelected()
                    ? "indeterminate"
                    : table.getIsAllPageRowsSelected()
                }
                onTogglePage={(value) => table.toggleAllPageRowsSelected(value)}
                onSelectAll={takesAll ? ticked.selectAll : undefined}
                onClear={ticked.clear}
              >
                {ticked.count <= STOCK_EDITOR_MAX && (
                  <Button
                    size="small"
                    variant="secondary"
                    // A grid is no use on a phone, where the plugin's action does the work.
                    className={bulk ? "max-sm:hidden" : undefined}
                    onClick={() =>
                      navigate(stockEditorPath(ticked.selection!, params))
                    }
                  >
                    {t("inventory.stock.action")}
                  </Button>
                )}
                {bulk && (
                  <bulk.Actions
                    resource="inventory_item"
                    selection={ticked.selection}
                    count={ticked.count}
                    clear={ticked.clear}
                  />
                )}
              </SelectionBar>
            ) : undefined
          }
        />
      </Container>
    </div>
  )
}

/** The stock tabs, bound to the `stock` param. A tab past the address budget isn't offered (tab-ids.ts). */
export const useInventoryListTabs = (
  stats: InventoryStats | null
): SegmentTab[] | undefined => {
  const { t } = useTranslation()
  return stats
    ? (["all", "stocked", "low", "out"] as const)
        .filter(
          (value) => value === "all" || stats.counts[value] <= TAB_ID_BUDGET
        )
        .map((value) => ({
          value,
          label: t(`inventory.list.tabs.${value}`),
          count: stats.counts[value],
        }))
    : undefined
}
