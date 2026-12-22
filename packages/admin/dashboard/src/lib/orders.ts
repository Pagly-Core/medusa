import { AdminOrder, AdminOrderLineItem, HttpTypes } from "@medusajs/types"

export const getPaymentsFromOrder = (order: HttpTypes.AdminOrder) => {
  return order.payment_collections
    .map((collection: HttpTypes.AdminPaymentCollection) => collection.payments)
    .flat(1)
    .filter(Boolean) as HttpTypes.AdminPayment[]
}

/**
 * Pagly: every method that takes products to the customer, oldest first. An
 * exchange's or claim's own shipment counts; what brings products back always
 * has a `return_id`, also inside an exchange or claim. (A canceled one's
 * methods leave the order.)
 */
export const getOutboundShippingMethods = (
  order: Pick<AdminOrder, "shipping_methods">
) =>
  (order.shipping_methods ?? [])
    .filter((method) => !method.detail?.return_id)
    .sort((a, b) =>
      (a.created_at as string).localeCompare(b.created_at as string)
    )

/**
 * Returns a limit for number of reservations that order can have.
 */
export function getReservationsLimitCount(order: AdminOrder) {
  if (!order?.items?.length) {
    return 0
  }

  return order.items.reduce(
    (acc: number, item: AdminOrderLineItem) =>
      acc + (item.variant?.inventory_items?.length || 1),
    0
  )
}
