import { MedusaError } from "@medusajs/framework/utils"

type Line = { id: string; requires_shipping?: boolean | null }

type ShippingOptionSource = {
  input: {
    shipping_option_id?: string | null
    items?: { id: string }[] | null
  }
  order: {
    id?: string
    items?: Line[] | null
    shipping_methods?: { shipping_option_id?: string | null }[] | null
  }
  /** The lines being fulfilled when the caller passes its own list. */
  itemsList?: Line[] | null
}

/**
 * Pagly: the provider a fulfillment where nothing ships goes through. Such an
 * order has no shipping method (decided 2026-11-23), so no option names one;
 * it never borrows another option's provider, which could be a carrier's.
 */
export const NO_SHIPPING_PROVIDER_ID = "manual_manual"

/**
 * Pagly: the shipping option a fulfillment uses: the request's, else the one
 * the order's shipping methods name. With neither, a fulfillment of items
 * that ship is refused here: looking an option up by an undefined id crashed
 * with a TypeError, or picked an unrelated option (Pagly-Core/pagly-app#1219).
 * When nothing being fulfilled ships, only the request's option counts, else `null`.
 */
export function fulfillmentShippingOptionId({
  input,
  order,
  itemsList,
}: ShippingOptionSource): string | null {
  const lines = new Map((itemsList ?? order.items ?? []).map((line) => [line.id, line]))
  // As the fulfillment counts it: no items listed is taken as shipping.
  const ships = input.items?.length
    ? input.items.some((item) => !!lines.get(item.id)?.requires_shipping)
    : true

  // Nothing being fulfilled ships: only an option the request names. The
  // order's method belongs to the lines that ship (a carrier's, say), and
  // would buy a label for lines that don't.
  if (!ships) {
    return input.shipping_option_id ?? null
  }

  const id =
    input.shipping_option_id ??
    order.shipping_methods?.find((method) => method.shipping_option_id)
      ?.shipping_option_id

  if (!id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Cannot create a fulfillment for order ${order.id} without a shipping option. Pass shipping_option_id, or add a shipping method with a shipping option to the order.`
    )
  }

  return id
}
