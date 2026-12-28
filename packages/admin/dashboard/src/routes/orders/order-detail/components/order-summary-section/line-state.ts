import { HttpTypes } from "@medusajs/types"

import { ExtendedOrderFulfillment } from "../../constants"

export type LineState = {
  key: string
  color: "orange" | "blue" | "green" | "grey"
  values?: Record<string, number>
}

const ISSUED = new Set(["captured", "partially_refunded", "refunded"])

/**
 * Pagly: where one product line stands, said on the line itself, so the
 * order page lists each product once instead of again in an unfulfilled
 * card and each shipment. What came back goes first, damaged ones included,
 * then what is on its way back; then, unless all of it left, where the rest
 * is. A canceled order says nothing.
 */
export const getLineStates = (
  item: HttpTypes.AdminOrderLineItem,
  order: HttpTypes.AdminOrder
): LineState[] => {
  if (order.status === "canceled") {
    return []
  }

  const total = item.quantity
  const returning = item.detail.return_requested_quantity ?? 0
  const returned =
    (item.detail.return_received_quantity ?? 0) +
    (item.detail.return_dismissed_quantity ?? 0)

  if (returned >= total) {
    return [{ key: "orders.lineState.returned", color: "grey" }]
  }

  const states: LineState[] = []

  if (returned > 0) {
    states.push({
      key: "orders.lineState.partlyReturned",
      color: "grey",
      values: { done: returned, total },
    })
  }

  if (returning > 0) {
    states.push(
      returned > 0
        ? {
            key: "orders.lineState.onItsWayBack",
            color: "orange",
            values: { n: returning },
          }
        : returning < total
        ? {
            key: "orders.lineState.partlyReturning",
            color: "orange",
            values: { done: returning, total },
          }
        : { key: "orders.lineState.returnRequested", color: "orange" }
    )
  }

  // Pagly: a gift card issues itself once the order is paid: nobody prepares it.
  if ((item as { is_giftcard?: boolean }).is_giftcard) {
    return !states.length && ISSUED.has(order.payment_status)
      ? [{ key: "orders.lineState.delivered", color: "green" }]
      : states
  }

  const sending = getSendingState(item, order)

  return !states.length || sending.color !== "green"
    ? [...states, sending]
    : states
}

/** Where the line is on its way to the customer. */
const getSendingState = (
  item: HttpTypes.AdminOrderLineItem,
  order: HttpTypes.AdminOrder
): LineState => {
  const detail = item.detail
  const quantity = item.quantity

  // A line that doesn't ship is done once it is prepared.
  if (
    detail.delivered_quantity >= quantity ||
    (!item.requires_shipping && detail.fulfilled_quantity >= quantity)
  ) {
    return { key: "orders.lineState.delivered", color: "green" }
  }

  if (detail.shipped_quantity >= quantity) {
    // Numbered as Envío numbers its shipments: every fulfillment, in order.
    const fulfillments = order.fulfillments ?? []

    if (fulfillments.length > 1) {
      const index = fulfillments.findIndex(
        (fulfillment) =>
          fulfillment.shipped_at &&
          !fulfillment.canceled_at &&
          (fulfillment as ExtendedOrderFulfillment).items?.some(
            (line) => line.line_item_id === item.id
          )
      )

      if (index > -1) {
        return {
          key: "orders.lineState.shippedIn",
          color: "green",
          values: { n: index + 1 },
        }
      }
    }

    return { key: "orders.lineState.shipped", color: "green" }
  }

  if (detail.shipped_quantity > 0) {
    return {
      key: "orders.lineState.partlyShipped",
      color: "orange",
      values: { done: detail.shipped_quantity, total: quantity },
    }
  }

  if (detail.fulfilled_quantity >= quantity) {
    return { key: "orders.lineState.prepared", color: "blue" }
  }

  return { key: "orders.lineState.toPrepare", color: "orange" }
}
