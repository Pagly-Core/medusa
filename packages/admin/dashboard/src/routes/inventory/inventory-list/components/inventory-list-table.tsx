import { Button, Container } from "@medusajs/ui"

import { RowSelectionState } from "@tanstack/react-table"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom"
import {
  PaglyListPage,
  pageOfIds,
  SegmentedTabs,
  StatCards,
} from "../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../components/table/data-table"
import { useInventoryItems } from "../../../../hooks/api/inventory"
import { useDataTable } from "../../../../hooks/use-data-table"
import { INVENTORY_ITEM_IDS_KEY } from "../../common/constants"
import { StockBucket, useInventoryStats } from "./inventory-stats"
import {
  INVENTORY_LIST_FIELDS,
  useInventoryTableColumns,
} from "./use-inventory-table-columns"
import { useInventoryTableFilters } from "./use-inventory-table-filters"
import { useInventoryTableQuery } from "./use-inventory-table-query"

const PAGE_SIZE = 20

export const InventoryListTable = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()

  const [selection, setSelection] = useState<RowSelectionState>({})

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
    stats && bucket !== "all" ? stats.ids[bucket] ?? [] : undefined
  const narrowed = Object.entries(raw).some(
    ([key, value]) => !!value && !["offset", "order", "stock"].includes(key)
  )

  const {
    inventory_items,
    count: listed,
    isPending: isLoading,
    isError,
    error,
  } = useInventoryItems(
    {
      ...searchParams,
      fields: INVENTORY_LIST_FIELDS,
      ...(bucketIds
        ? narrowed
          ? { id: bucketIds.length ? bucketIds : ["none"] }
          : pageOfIds(bucketIds, searchParams.offset, PAGE_SIZE)
        : {}),
    },
  )

  // With a search or filter on top, the API filters the tab's ids and counts.
  const count = bucketIds && !narrowed ? bucketIds.length : listed
  const filters = useInventoryTableFilters()
  const columns = useInventoryTableColumns()

  const { table } = useDataTable({
    data: inventory_items,
    columns,
    count,
    enablePagination: true,
    getRowId: (row) => row.id,
    pageSize: PAGE_SIZE,
    enableRowSelection: true,
    rowSelection: {
      state: selection,
      updater: setSelection,
    },
  })

  if (isError) {
    throw error
  }

  return (
    <PaglyListPage
      title={t("inventory.domain")}
      actions={
        <>
          <Button size="small" variant="secondary" asChild>
            <Link to={`export${location.search}`}>{t("actions.export")}</Link>
          </Button>
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("inventory.list.create")}</Link>
          </Button>
        </>
      }
    >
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
              hint: t("inventory.list.stats.lowHint"),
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
      <Container className="divide-y overflow-hidden p-0">
      <_DataTable
        noRecords={{
          kind: "inventory",
          action: {
            to: "create",
            label: t("emptyStates.inventory.action"),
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
        tabs={
          stats ? (
            <SegmentedTabs
              param="stock"
              tabs={(["all", "stocked", "low", "out"] as const).map((value) => ({
                value,
                label: t(`inventory.list.tabs.${value}`),
                count: stats.counts[value],
              }))}
            />
          ) : undefined
        }
        commands={[
          {
            action: async (selection) => {
              navigate(
                `stock?${INVENTORY_ITEM_IDS_KEY}=${Object.keys(selection).join(
                  ","
                )}`
              )
            },
            label: t("inventory.stock.action"),
            shortcut: "i",
          },
        ]}
      />
      </Container>
    </PaglyListPage>
  )
}
