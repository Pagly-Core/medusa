export type ItemWithShippingProfile = {
  variant?: {
    product?: { shipping_profile?: { id?: string } | null } | null
  } | null
}

/**
 * Returns the subset of cart/order items whose product is linked to the given
 * shipping profile. Used to project an item list to the items that actually
 * ship under a specific shipping option, so calculated-price providers only
 * see the items they will price.
 *
 * Items with no linked shipping profile are excluded (unprofiled products
 * aren't shippable in Medusa's link-module model). A falsy `shippingProfileId`
 * returns `[]` rather than the full list to fail closed.
 */
export const filterCartItemsByShippingProfile = <
  T extends ItemWithShippingProfile
>(
  items: T[] | undefined | null,
  shippingProfileId: string | undefined | null
): T[] => {
  if (!items?.length || !shippingProfileId) {
    return []
  }

  return items.filter(
    (item) => item.variant?.product?.shipping_profile?.id === shippingProfileId
  )
}

// Pagly: which lines ship, and the profiles that pick a cart's options.
export type ShippableItem = ItemWithShippingProfile & {
  requires_shipping?: boolean | null
}

/**
 * Whether a cart/order line ships: it requires shipping and its product has a
 * shipping profile. A line with no profile can't be shipped by any option (a
 * cart is offered its profiles' options, and a carrier is given its
 * profile's lines), so it neither picks the options nor counts toward their
 * free-over thresholds.
 */
export const isShippableLine = (
  item: ShippableItem | null | undefined
): boolean =>
  !!item?.requires_shipping && !!item.variant?.product?.shipping_profile?.id

/**
 * Returns the distinct shipping profile ids of the cart items that require
 * shipping. A cart can only use the shipping options of these profiles, so
 * the shipping option queries filter by them.
 *
 * Items that don't require shipping, and items whose product has no linked
 * shipping profile, are skipped. An empty result means there is no profile to
 * filter by, and callers leave the shipping options unfiltered.
 */
export const getCartShippingProfileIds = (
  items: ShippableItem[] | undefined | null
): string[] => {
  const profileIds = new Set<string>()

  for (const item of items ?? []) {
    if (isShippableLine(item)) {
      profileIds.add(item.variant!.product!.shipping_profile!.id!)
    }
  }

  return Array.from(profileIds)
}
