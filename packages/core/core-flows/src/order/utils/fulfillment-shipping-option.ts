type ShippingOptionSource = {
  input: { shipping_option_id?: string | null }
  order: { shipping_methods?: { shipping_option_id?: string | null }[] | null }
}

/**
 * The shipping option a fulfillment uses: the request's, else the order's first shipping method's.
 */
export function fulfillmentShippingOptionId({
  input,
  order,
}: ShippingOptionSource): string | undefined {
  return (
    input.shipping_option_id ?? order.shipping_methods?.[0]?.shipping_option_id ?? undefined
  )
}
