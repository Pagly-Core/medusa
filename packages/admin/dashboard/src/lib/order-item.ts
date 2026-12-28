import { AdminOrderLineItem } from "@medusajs/types"

/**
 * How many units of a line are still to be prepared. Every part of the admin
 * that says what is left asks here.
 */
export const getFulfillableQuantity = (item: AdminOrderLineItem) => {
  // Pagly: a gift card issues itself: nobody prepares it.
  return (item as { is_giftcard?: boolean }).is_giftcard
    ? 0
    : item.quantity - item.detail.fulfilled_quantity
}
