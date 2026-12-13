import { Button, Container } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Link, Outlet, useLocation, useSearchParams } from "react-router-dom"

import {
  PaglyListPage,
  tabIds,
  TAB_ID_BUDGET,
  SegmentedTabs,
  StatCards,
} from "../../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../../components/table/data-table/data-table"
import { useOrders } from "../../../../../hooks/api/orders"
import { useOrderTableQuery } from "../../../../../hooks/table/query/use-order-table-query"
import { useDataTable } from "../../../../../hooks/use-data-table"
import { getLocaleAmount } from "../../../../../lib/money-amount-helpers"
import {
  narrowedIds,
  orderListError,
  useOrderListExtension,
} from "../../../../../lib/order-list-extension"

import { useOrderTableFilters } from "../../../../../hooks/table/filters"
import { DEFAULT_FIELDS } from "../../const"
import { useOrderListColumns } from "./order-list-columns"
import { OrderBucket, useOrderStats } from "./order-stats"

const PAGE_SIZE = 20

/**
 * Pagly: the Companion App order list. Today's figures over the list, tabs
 * for what needs doing (to prepare, to collect, shipped) and badges for the
 * payment and fulfillment.
 */
export const OrderListTable = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const [params] = useSearchParams()

  const { searchParams, raw } = useOrderTableQuery({
    pageSize: PAGE_SIZE,
  })
  const stats = useOrderStats()
  const asked = params.get("tab")
  const bucket: OrderBucket =
    asked === "prepare" || asked === "unpaid" || asked === "shipped"
      ? asked
      : "all"
  // The API has no payment or fulfillment filter: a tab narrows to its orders.
  const bucketIds =
    stats && bucket !== "all" ? tabIds(stats.ids[bucket]) ?? undefined : undefined

  // A plugin's columns and filters (the delivery day); its filters narrow by id.
  const extension = useOrderListExtension(params)
  const ids = narrowedIds(bucketIds, extension.ids)

  const { orders, count, isError, error, isLoading } = useOrders(
    {
      fields: [DEFAULT_FIELDS, "customer_id", extension.fields]
        .filter(Boolean)
        .join(","),
      ...searchParams,
      ...(ids ? { id: ids } : {}),
    },
    {
      placeholderData: keepPreviousData,
      // While the plugin's ids load, nothing is asked: never the whole list.
      enabled: ids !== null && !extension.error,
    }
  )

  const coreFilters = useOrderTableFilters()
  const filters = useMemo(
    () => [...coreFilters, ...(extension.filters ?? [])],
    [coreFilters, extension.filters]
  )
  const columns = useOrderListColumns(
    stats?.perCustomer ?? null,
    extension.columns
  )

  const { table } = useDataTable({
    data: orders ?? [],
    columns,
    enablePagination: true,
    count,
    pageSize: PAGE_SIZE,
  })

  // The plugin's ids failing is the list's error too: never an endless wait.
  const failed = orderListError({ isError, error }, extension)
  if (failed) {
    throw failed
  }

  const money = (amount: number) =>
    stats?.currency
      ? getLocaleAmount(amount, stats.currency, { wholeWithoutCents: true })
      : String(amount)

  return (
    <PaglyListPage
      title={t("orders.domain")}
      actions={
        <Button size="small" variant="secondary" asChild>
          <Link to={`export${location.search}`}>{t("actions.export")}</Link>
        </Button>
      }
    >
      {stats && (
        <StatCards
          cards={[
            {
              label: t("orders.list.stats.today"),
              value: stats.today,
              hint: t("orders.list.stats.todayHint", {
                amount: money(stats.todaySales),
              }),
            },
            {
              label: t("orders.list.tabs.prepare"),
              value: stats.counts.prepare,
              dot: "amber",
              hint: (
                <span className="flex items-center gap-x-1.5">
                  {t("orders.list.stats.prepareHint")}
                  {stats.counts.prepare > 0 && (
                    <>
                      <span aria-hidden className="bg-ui-fg-muted size-0.5 rounded-full" />
                      <Link
                        to="?tab=prepare"
                        className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
                      >
                        {t("orders.list.stats.see")}
                      </Link>
                    </>
                  )}
                </span>
              ),
            },
            {
              label: t("orders.list.tabs.unpaid"),
              value: stats.counts.unpaid,
              dot: "red",
              hint: t("orders.list.stats.unpaidHint", {
                amount: money(stats.toCollect),
              }),
            },
            {
              label: t("orders.list.stats.shippedToday"),
              value: stats.shippedToday,
              hint: t("orders.list.stats.shippedHint", {
                count: stats.trackedToday,
              }),
            },
          ]}
        />
      )}
      <Container className="divide-y overflow-hidden p-0">
        <_DataTable
          columns={columns}
          table={table}
          pagination
          navigateTo={(row) => `/orders/${row.original.id}`}
          filters={filters}
          count={count}
          search
          isLoading={isLoading || ids === null}
          pageSize={PAGE_SIZE}
          tabs={
            stats ? (
              <SegmentedTabs
                param="tab"
                // A tab past the address budget isn't offered (tab-ids.ts).
                tabs={(["all", "prepare", "unpaid", "shipped"] as const)
                  .filter(
                    (value) =>
                      value === "all" || stats.counts[value] <= TAB_ID_BUDGET
                  )
                  .map((value) => ({
                    value,
                    label: t(`orders.list.tabs.${value}`),
                    count: stats.counts[value],
                  }))}
              />
            ) : undefined
          }
          orderBy={[
            { key: "display_id", label: t("orders.fields.displayId") },
            { key: "created_at", label: t("fields.createdAt") },
            { key: "updated_at", label: t("fields.updatedAt") },
          ]}
          queryObject={{
            ...raw,
            ...extension.query,
            tab: bucketIds ? bucket : undefined,
          }}
          noRecords={{
            kind: "orders",
          }}
        />
      </Container>
      <Outlet />
    </PaglyListPage>
  )
}
