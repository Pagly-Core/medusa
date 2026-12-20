import { MedusaError } from "@medusajs/framework/utils"

type ShippingOptionSource = {
  input: { shipping_option_id?: string | null }
  order: {
    id?: string
    shipping_methods?: { shipping_option_id?: string | null }[] | null
  }
}

/**
 * Pagly: the shipping option a fulfillment uses: the request's, else the order's first shipping
 * method's. With neither, the fulfillment is refused here: looking an option up by an undefined id
 * crashed with a TypeError, or picked an unrelated option (Pagly-Core/pagly-app#1219).
 */
export function fulfillmentShippingOptionId({
  input,
  order,
}: ShippingOptionSource): string {
  const id =
    input.shipping_option_id ?? order.shipping_methods?.[0]?.shipping_option_id

  if (!id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Cannot create a fulfillment for order ${order.id} without a shipping option. Pass shipping_option_id, or add a shipping method with a shipping option to the order.`
    )
  }

  return id
}
