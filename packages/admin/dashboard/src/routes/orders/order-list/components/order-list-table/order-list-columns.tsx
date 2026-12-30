import { HttpTypes } from "@medusajs/types"
import { Checkbox, clx } from "@medusajs/ui"
import { createColumnHelper } from "@tanstack/react-table"
import { useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"

import {
  StatusBadge,
  StatusTone,
} from "../../../../../components/common/status-badge"
import type { DataTableOrderByKey } from "../../../../../components/table/data-table/data-table-order-by/data-table-order-by"
import { PlaceholderCell } from "../../../../../components/table/table-cells/common/placeholder-cell"
import { CountryCell } from "../../../../../components/table/table-cells/order/country-cell"
import { countries } from "../../../../../lib/data/countries"
import { getLocaleAmount } from "../../../../../lib/money-amount-helpers"
import {
  getOrderFulfillmentStatus,
  getOrderPaymentStatus,
} from "../../../../../lib/order-helpers"
import { isRefundedUnprepared } from "../../../../../lib/order-refunded"
import type { OrderListColumn } from "../../../../../lib/order-list-extension"
import { orderNumber } from "../../../../../lib/order-number"
import { seededName } from "../../../../../lib/seeded-names"

const columnHelper = createColumnHelper<HttpTypes.AdminOrder>()

const NO_COLUMNS: OrderListColumn[] = []

const TONE: Record<string, StatusTone> = {
  red: "red",
  orange: "amber",
  green: "green",
  grey: "grey",
}

/** "Hoy, 16:27", "Ayer, 9:05", or the date for older orders. */
export const orderWhen = (
  date: Date,
  t: (key: string, o?: Record<string, unknown>) => string,
  language: string,
  now = new Date()
) => {
  // A 24-hour clock, as the store's merchants read it ("16:27").
  const time = new Intl.DateTimeFormat(language, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date)
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  const diff = Math.round(
    (day.getTime() - new Date(date).setHours(0, 0, 0, 0)) / 86400000
  )
  if (diff === 0) return t("orders.list.today", { time })
  if (diff === 1) return t("orders.list.yesterday", { time })
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  }).format(date)
}

/**
 * Pagly: the order list's sort menu. The sales channel groups each
 * channel's orders together (the store, Mercado Libre, a connector): it
 * sorts by the order's own channel id, as the channel is another module.
 */
export const useOrderListSorts = (): DataTableOrderByKey<HttpTypes.AdminOrder>[] => {
  const { t } = useTranslation()
  return useMemo(
    (): DataTableOrderByKey<HttpTypes.AdminOrder>[] => [
      { key: "display_id", label: t("orders.fields.displayId") },
      { key: "created_at", label: t("fields.createdAt") },
      { key: "updated_at", label: t("fields.updatedAt") },
      { key: "sales_channel_id", label: t("fields.salesChannel") },
    ],
    [t]
  )
}

/**
 * Pagly: the Companion App order list. The number and when, the customer with
 * their order count, the channel, payment and fulfillment as badges, and the
 * total with the destination's flag.
 */
export const useOrderListColumns = (
  perCustomer: Map<string, number> | null,
  /** A plugin's own columns (`__paglyUseOrderList`), drawn before the total. */
  extra: OrderListColumn[] = NO_COLUMNS,
  /** A checkbox on each order, for a plugin's commands. */
  selectable = false
) => {
  const { t, i18n } = useTranslation()
  // The plugin's columns by id: new arrays of the same columns keep the
  // table's columns; a cell reads the latest Cell and header when drawn.
  const latest = useRef(extra)
  latest.current = extra
  const extraKey = extra.map(({ id }) => id).join("\u0000")
  const pluginColumn = (id: string) => latest.current.find((column) => column.id === id)

  return useMemo(
    () => [
      ...(selectable
        ? [
            columnHelper.display({
              id: "select",
              header: ({ table }) => (
                <Checkbox
                  aria-label={t("general.selectAll")}
                  checked={
                    table.getIsSomePageRowsSelected()
                      ? "indeterminate"
                      : table.getIsAllPageRowsSelected()
                  }
                  onCheckedChange={(value) =>
                    table.toggleAllPageRowsSelected(!!value)
                  }
                />
              ),
              cell: ({ row }) => (
                <Checkbox
                  aria-label={`${t("general.select")} ${orderNumber(
                    row.original
                  )}`}
                  checked={row.getIsSelected()}
                  onCheckedChange={(value) => row.toggleSelected(!!value)}
                />
              ),
            }),
          ]
        : []),
      columnHelper.display({
        id: "order",
        header: () => t("orders.list.order"),
        cell: ({ row }) => (
          <div className="flex flex-col py-2.5">
            <span className="txt-compact-small-plus text-ui-fg-base">
              {orderNumber(row.original)}
            </span>
            <span className="txt-compact-small text-ui-fg-subtle">
              {orderWhen(new Date(row.original.created_at), t as any, i18n.language)}
            </span>
          </div>
        ),
      }),
      columnHelper.display({
        id: "customer",
        header: () => t("fields.customer"),
        cell: ({ row }) => {
          const order = row.original
          const email = order.customer?.email ?? order.email
          if (!email) return <PlaceholderCell />
          const who = order.customer_id || order.email || ""
          const count = perCustomer?.get(who)
          return (
            <div className="flex items-center gap-x-2.5">
              <span
                aria-hidden
                className="txt-compact-small-plus flex size-[34px] shrink-0 items-center justify-center rounded-full bg-[#acb1f1] text-[#2b2f7a]"
              >
                {(order.customer?.first_name || email)[0]?.toUpperCase()}
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="txt-compact-small text-ui-fg-base truncate">
                  {email}
                </span>
                {count !== undefined && (
                  <span className="txt-compact-small text-ui-fg-subtle">
                    {t("orders.list.orderCount", { count })}
                  </span>
                )}
              </div>
            </div>
          )
        },
      }),
      columnHelper.display({
        id: "sales_channel",
        header: () => t("fields.salesChannel"),
        cell: ({ row }) =>
          row.original.sales_channel ? (
            <span className="txt-compact-small-plus">
              {seededName(t, row.original.sales_channel.name)}
            </span>
          ) : (
            <PlaceholderCell />
          ),
      }),
      columnHelper.display({
        id: "payment_status",
        header: () => t("orders.list.payment"),
        cell: ({ row }) => {
          const { label, color } = getOrderPaymentStatus(
            t,
            row.original.payment_status
          )
          return <StatusBadge tone={TONE[color] ?? "grey"}>{label}</StatusBadge>
        },
      }),
      columnHelper.display({
        id: "fulfillment_status",
        header: () => t("fields.fulfillment"),
        cell: ({ row }) => {
          // Pagly: nothing is left to prepare once all its money went back, which its payment says.
          if (
            !row.original.fulfillment_status ||
            isRefundedUnprepared(row.original)
          ) {
            return <PlaceholderCell />
          }
          const { label, color } = getOrderFulfillmentStatus(
            t,
            row.original.fulfillment_status,
            // Pagly: a canceled order says so in place of its preparation.
            row.original.status
          )
          return <StatusBadge tone={TONE[color] ?? "grey"}>{label}</StatusBadge>
        },
      }),
      ...extra.map(({ id }) =>
        columnHelper.display({
          id,
          header: () => pluginColumn(id)?.header ?? null,
          cell: ({ row }) => {
            const Cell = pluginColumn(id)?.Cell
            return Cell ? <Cell order={row.original} /> : null
          },
        })
      ),
      columnHelper.display({
        id: "total",
        header: () => (
          <div className="w-full text-right">{t("orders.list.total")}</div>
        ),
        cell: ({ row }) => {
          const order = row.original
          const country = countries.find(
            (c) => c.iso_2 === order.shipping_address?.country_code
          )
          // A fully refunded order shows what was refunded, struck through.
          const refunded = order.payment_status === "refunded"
          const amount = refunded
            ? (order.payment_collections ?? []).reduce(
                (sum, collection) => sum + (collection.refunded_amount ?? 0),
                0
              )
            : order.total
          return (
            <div className="flex items-center justify-end gap-x-2.5">
              <span
                className={clx(
                  "txt-compact-small-plus tabular-nums",
                  refunded && "text-ui-fg-muted line-through"
                )}
              >
                {getLocaleAmount(amount, order.currency_code, {
                  wholeWithoutCents: true,
                })}
              </span>
              <CountryCell country={country} />
            </div>
          )
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the plugin's columns by id (extraKey); cells read `latest`
    [t, i18n.language, perCustomer, extraKey, selectable]
  )
}
