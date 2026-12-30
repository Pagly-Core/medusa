import { HttpTypes } from "@medusajs/types"
import { Container } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import { RowSelectionState } from "@tanstack/react-table"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, Outlet, useSearchParams } from "react-router-dom"

import {
  SegmentTab,
  StatCards,
  tabIds,
  TAB_ID_BUDGET,
} from "../../../../../components/layout/pagly-page"
import { _DataTable } from "../../../../../components/table/data-table/data-table"
import { useOrders } from "../../../../../hooks/api/orders"
import { useStore } from "../../../../../hooks/api/store"
import { useOrderTableQuery } from "../../../../../hooks/table/query/use-order-table-query"
import { useDataTable } from "../../../../../hooks/use-data-table"
import {
  narrowedIds,
  orderListError,
  useOrderListExtension,
} from "../../../../../lib/order-list-extension"
import { REFUNDED_FIELDS } from "../../../../../lib/order-refunded"

import { useOrderTableFilters } from "../../../../../hooks/table/filters"
import { DEFAULT_FIELDS } from "../../const"
import { useOrderListColumns, useOrderListSorts } from "./order-list-columns"
import {
  CurrencyAmounts,
  OrderBucket,
  OrderStats,
  readAmounts,
  useOrderStats,
} from "./order-stats"

const PAGE_SIZE = 20

/**
 * Pagly: the Companion App order list. Today's figures over the list, tabs
 * for what needs doing (to prepare, to collect, shipped) and badges for the
 * payment and fulfillment. The tabs are the page header's (order-list.tsx).
 */
export const OrderListTable = () => {
  const { t } = useTranslation()
  const [params] = useSearchParams()

  const { searchParams, raw } = useOrderTableQuery({
    pageSize: PAGE_SIZE,
  })
  const stats = useOrderStats()
  const { store } = useStore()
  const asked = params.get("tab")
  const bucket: OrderBucket =
    asked === "prepare" || asked === "unpaid" || asked === "shipped"
      ? asked
      : "all"
  // The API has no payment or fulfillment filter: a tab narrows to its orders.
  const bucketIds =
    stats && bucket !== "all"
      ? tabIds(stats.ids[bucket]) ?? undefined
      : undefined

  // A plugin's columns and filters (the delivery day); its filters narrow by id.
  const extension = useOrderListExtension(params)
  const ids = narrowedIds(bucketIds, extension.ids)

  const { orders, count, isError, error, isLoading, isPlaceholderData } = useOrders(
    {
      fields: [
        DEFAULT_FIELDS,
        "customer_id",
        REFUNDED_FIELDS,
        extension.fields,
      ]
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
  const sorts = useOrderListSorts()
  const commands = extension.commands ?? []
  const selectable = commands.length > 0
  const columns = useOrderListColumns(
    stats?.perCustomer ?? null,
    extension.columns,
    selectable
  )

  // Ticked orders hold from page to page and however the list is sorted, and
  // go once a search, a filter or a tab changes which orders it lists.
  const { limit: _limit, offset: _offset, order: _order, ...narrowed } =
    searchParams
  const listed = JSON.stringify([bucket, narrowed, extension.query])
  const [ticked, setTicked] = useState<RowSelectionState>({})
  const [tickedIn, setTickedIn] = useState(listed)
  if (tickedIn !== listed) {
    setTickedIn(listed)
    setTicked({})
  }
  // While a new list loads the last one's orders still show: none is ticked.
  const [shown, setShown] = useState(listed)
  if (!isPlaceholderData && shown !== listed) {
    setShown(listed)
  }
  const loadingList = isPlaceholderData && shown !== listed

  const { table } = useDataTable({
    data: orders ?? [],
    columns,
    enablePagination: true,
    count,
    pageSize: PAGE_SIZE,
    ...(selectable && {
      enableRowSelection: true,
      getRowId: (order: HttpTypes.AdminOrder) => order.id,
      rowSelection: {
        state: ticked,
        updater: (next) => !loadingList && setTicked(next),
      },
    }),
  })

  // The plugin's ids failing is the list's error too: never an endless wait.
  const failed = orderListError({ isError, error }, extension)
  if (failed) {
    throw failed
  }

  // Pagly: the store's currency, or the last order's until the store is read.
  const own =
    store?.supported_currencies?.find((c) => c.is_default)?.currency_code ||
    stats?.currency
  const money = (amounts: CurrencyAmounts) =>
    own ? readAmounts(amounts, own) : "0"

  return (
    <div className="flex flex-col gap-y-5">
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
                      <span
                        aria-hidden
                        className="bg-ui-fg-muted size-0.5 rounded-full"
                      />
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
          orderBy={sorts}
          queryObject={{
            ...raw,
            ...extension.query,
            tab: bucketIds ? bucket : undefined,
          }}
          noRecords={{
            kind: "orders",
          }}
          commands={commands.map(({ label, action, shortcut }) => ({
            label,
            shortcut,
            action: async (selection) => action(Object.keys(selection)),
          }))}
        />
      </Container>
      <Outlet />
    </div>
  )
}

/**
 * The tabs for what needs doing (to prepare, to collect, shipped), bound to
 * the `tab` param. A tab past the address budget isn't offered (tab-ids.ts).
 */
export const useOrderListTabs = (
  stats: OrderStats | null
): SegmentTab[] | undefined => {
  const { t } = useTranslation()
  return stats
    ? (["all", "prepare", "unpaid", "shipped"] as const)
        .filter(
          (value) => value === "all" || stats.counts[value] <= TAB_ID_BUDGET
        )
        .map((value) => ({
          value,
          label: t(`orders.list.tabs.${value}`),
          count: stats.counts[value],
        }))
    : undefined
}
