import { isShippableLine, ShippableItem } from "./filter-items-by-shipping-profile"

// Pagly: where each item of a cart will be fulfilled from.
export type ShippingOptionWithLocation = {
  shipping_profile_id?: string | null
  service_zone?: {
    fulfillment_set?: { location?: { id?: string } | null } | null
  } | null
}

/**
 * Maps each variant in the cart that ships to the stock location of the
 * shipping option that serves it: the cart's option of the item's own
 * shipping profile. A cart has one shipping method per profile, so a workshop
 * picked up at the Showroom maps to the Showroom and a cushion delivered from
 * the Depósito to the Depósito.
 *
 * Items that don't ship, and items whose option has no location, are left
 * out: they are reserved wherever the sales channel has their stock.
 */
export const getFulfillmentLocationIdsByVariant = (
  items: (ShippableItem & { variant_id?: string | null })[] | undefined | null,
  shippingOptions: ShippingOptionWithLocation[] | undefined | null
): Record<string, string> => {
  const locationByProfile = new Map<string, string>()

  for (const option of shippingOptions ?? []) {
    const locationId = option.service_zone?.fulfillment_set?.location?.id

    if (
      option.shipping_profile_id &&
      locationId &&
      !locationByProfile.has(option.shipping_profile_id)
    ) {
      locationByProfile.set(option.shipping_profile_id, locationId)
    }
  }

  const locations: Record<string, string> = {}

  for (const item of items ?? []) {
    if (!item.variant_id || !isShippableLine(item)) {
      continue
    }

    const locationId = locationByProfile.get(
      item.variant!.product!.shipping_profile!.id!
    )

    if (locationId) {
      locations[item.variant_id] = locationId
    }
  }

  return locations
}
