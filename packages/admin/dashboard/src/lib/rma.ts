import { AdminOrderLineItem } from "@medusajs/types"

/**
 * Pagly: how many units of a line the customer was sent: only prepared isn't
 * sent, unless the line doesn't ship.
 */
export function getSentQuantity(item: AdminOrderLineItem): number {
  const {
    shipped_quantity = 0,
    delivered_quantity = 0,
    fulfilled_quantity = 0,
  } = item.detail

  return Math.max(
    shipped_quantity,
    delivered_quantity,
    item.requires_shipping === false ? fulfilled_quantity : 0
  )
}

/**
 * Pagly: how many units of a line can still be asked back, as the server
 * counts them (`return-item.ts` in the order module): sent, less those on
 * their way back, back, damaged, and written off by a claim. A claim may ask
 * back the units it writes off.
 */
export function getReturnableQuantity(
  item: AdminOrderLineItem,
  isClaim = false
): number {
  const {
    return_requested_quantity = 0,
    return_received_quantity = 0,
    return_dismissed_quantity = 0,
    written_off_quantity = 0,
  } = item.detail

  const returned = return_requested_quantity + return_received_quantity
  // The damaged ones are written off too.
  const claimed = written_off_quantity - return_dismissed_quantity

  return (
    getSentQuantity(item) -
    return_dismissed_quantity -
    (isClaim ? returned : Math.max(returned, claimed))
  )
}
