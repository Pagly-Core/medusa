import { useOrders } from "../../../../../hooks/api/orders"
import { getLocaleAmount } from "../../../../../lib/money-amount-helpers"
import {
  isRefundedUnprepared,
  REFUNDED_FIELDS,
  RefundedOrder,
} from "../../../../../lib/order-refunded"
import { OpenOrders, useOpenOrders } from "../../../../../lib/open-orders"

/**
 * The cards and tabs read the store's latest orders in one call. A store
 * with more orders than this sees the list without them.
 */
export const ORDER_STATS_LIMIT = 300

export type OrderBucket = "all" | "prepare" | "unpaid" | "shipped"

export type StatOrder = RefundedOrder & {
  id: string
  created_at: string | Date
  total?: number | null
  currency_code?: string | null
  status?: string | null
  payment_status?: string | null
  fulfillment_status?: string | null
  customer_id?: string | null
  email?: string | null
  fulfillments?:
    | {
        shipped_at?: string | Date | null
        labels?: { tracking_number?: string | null }[] | null
      }[]
    | null
}

const UNPAID = new Set(["not_paid", "awaiting", "requires_action"])
const TO_PREPARE = new Set(["not_fulfilled", "partially_fulfilled"])
const SHIPPED = new Set([
  "shipped",
  "partially_shipped",
  "delivered",
  "partially_delivered",
])

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate()

/** Which tab an open order sits in; a canceled one sits in none. */
export const orderBuckets = (order: StatOrder): OrderBucket[] => {
  if (order.status === "canceled" || order.status === "draft") return ["all"]
  const buckets: OrderBucket[] = ["all"]
  // As the row's badge says it: anything not yet fulfilled, paid or not, but for one whose money all went back.
  if (
    TO_PREPARE.has(order.fulfillment_status ?? "") &&
    !isRefundedUnprepared(order)
  ) {
    buckets.push("prepare")
  }
  if (UNPAID.has(order.payment_status ?? "")) buckets.push("unpaid")
  if (SHIPPED.has(order.fulfillment_status ?? "")) buckets.push("shipped")
  return buckets
}

/** Pagly: money by currency code: one currency is never added to another. */
export type CurrencyAmounts = Record<string, number>

const addOrder = (
  amounts: CurrencyAmounts,
  { currency_code, total }: StatOrder
) => {
  if (currency_code && total) {
    amounts[currency_code] = (amounts[currency_code] ?? 0) + total
  }
}

/**
 * Pagly: each currency's amount apart, `own` (the store's) first: "$ 1.098,50
 * · USD 70,75". The others go by their code: a bare "$" reads as the store's.
 */
export const readAmounts = (amounts: CurrencyAmounts, own: string) => {
  const { [own]: ownAmount = 0, ...others } = amounts
  const codes = Object.keys(others).sort((a, b) => others[b] - others[a])

  return [
    ...(ownAmount || !codes.length ? [{ code: own, amount: ownAmount }] : []),
    ...codes.map((code) => ({ code, amount: others[code] })),
  ]
    .map(({ code, amount }) =>
      getLocaleAmount(amount, code, {
        wholeWithoutCents: true,
        currencyDisplay: code === own ? "narrowSymbol" : "code",
      })
    )
    .join(" · ")
}

/** What the cards over the orders say, and the orders each tab holds. */
export const orderStats = (
  orders: StatOrder[],
  now = new Date(),
  // Pagly: what the store says is left to do, which every other count reads too.
  open?: OpenOrders
) => {
  const ids: Record<OrderBucket, string[]> = {
    all: [],
    prepare: [],
    unpaid: [],
    shipped: [],
  }
  const perCustomer = new Map<string, number>()
  let today = 0
  const todaySales: CurrencyAmounts = {}
  const toCollect: CurrencyAmounts = {}
  let shippedToday = 0
  let trackedToday = 0
  let currency = ""
  const held = new Set(open?.waiting_for_payment)

  for (const order of orders) {
    for (const bucket of orderBuckets(order)) ids[bucket].push(order.id)
    const who = order.customer_id || order.email
    if (who) perCustomer.set(who, (perCustomer.get(who) ?? 0) + 1)
    if (order.status === "canceled") continue
    currency ||= order.currency_code ?? ""
    if (sameDay(new Date(order.created_at), now) && !held.has(order.id)) {
      today++
      addOrder(todaySales, order)
    }
    if (UNPAID.has(order.payment_status ?? "")) addOrder(toCollect, order)
    const shippedNow = (order.fulfillments ?? []).filter(
      (f) => f.shipped_at && sameDay(new Date(f.shipped_at), now)
    )
    if (shippedNow.length) {
      shippedToday++
      if (shippedNow.some((f) => f.labels?.some((l) => l.tracking_number))) {
        trackedToday++
      }
    }
  }

  if (open) {
    ids.prepare = open.prepare
  }

  return {
    ids,
    counts: {
      all: ids.all.length,
      prepare: ids.prepare.length,
      unpaid: ids.unpaid.length,
      shipped: ids.shipped.length,
    },
    today,
    todaySales,
    toCollect,
    shippedToday,
    trackedToday,
    currency,
    perCustomer,
  }
}

export type OrderStats = ReturnType<typeof orderStats>

/** `enabled: false` asks nothing and reads as no stats (the configurable table has none). */
export const useOrderStats = ({
  enabled = true,
}: { enabled?: boolean } = {}) => {
  const { orders, count, isPending } = useOrders(
    {
      limit: ORDER_STATS_LIMIT,
      order: "-created_at",
      fields: `id,created_at,total,currency_code,status,payment_status,fulfillment_status,customer_id,email,fulfillments.shipped_at,fulfillments.labels.tracking_number,${REFUNDED_FIELDS}`,
    },
    { enabled }
  )
  // Known only once they are read: a store with more of them asks this once, not again with each change.
  const tooMany = (count ?? 0) > ORDER_STATS_LIMIT
  const open = useOpenOrders(enabled && !tooMany)
  if (open === null || isPending || !orders || tooMany) {
    return null
  }
  return orderStats(orders as unknown as StatOrder[], new Date(), open)
}
