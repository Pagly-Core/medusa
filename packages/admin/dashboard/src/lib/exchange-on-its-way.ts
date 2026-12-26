import { HttpTypes } from "@medusajs/types"

/**
 * Pagly: what an exchange still waits for, at what the customer paid for it.
 * The order's total counts both products until the old one is received.
 */
export const exchangeOnItsWay = (
  order: HttpTypes.AdminOrder,
  returns: HttpTypes.AdminReturn[]
): { amount: number; count: number } => {
  const waiting = returns.filter(
    (one) =>
      one.exchange_id &&
      !one.canceled_at &&
      ["requested", "partially_received"].includes(one.status ?? "")
  )

  if (order.status === "canceled" || !waiting.length) {
    return { amount: 0, count: 0 }
  }

  const amount = (order.items ?? []).reduce((sum, item) => {
    const { detail } = item
    // What the line's total is for: the units that haven't come back.
    const left =
      item.quantity -
      (detail.return_received_quantity ?? 0) -
      (detail.return_dismissed_quantity ?? 0)
    const exchanged = waiting
      .flatMap((one) => one.items ?? [])
      .filter((row) => row.item_id === item.id)
      .reduce(
        (units, row) =>
          units + Math.max(row.quantity - (row.received_quantity ?? 0), 0),
        0
      )
    const units = Math.min(
      exchanged,
      detail.return_requested_quantity ?? 0,
      left
    )

    return units > 0 ? sum + (item.total / left) * units : sum
  }, 0)

  return { amount, count: waiting.length }
}
