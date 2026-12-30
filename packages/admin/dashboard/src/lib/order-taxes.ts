type Line = { is_tax_inclusive?: boolean }

/**
 * Pagly: whether an order's amounts are shown with their taxes: only when
 * every line and every way to ship includes them. Otherwise none is, and the
 * taxes have a row of their own. The draft order plugin has the same rule in
 * `lib/utils/tax-utils.ts`.
 */
export const isTaxIncluded = ({
  items,
  shipping_methods,
}: {
  items?: Line[] | null
  shipping_methods?: Line[] | null
}) =>
  !!items?.length &&
  [...items, ...(shipping_methods ?? [])].every(
    ({ is_tax_inclusive }) => is_tax_inclusive
  )

/**
 * Pagly: what a line's unit and the whole line cost before discounts, with
 * their taxes or without as the subtotal under them reads.
 */
export const lineAmounts = (
  item: {
    is_tax_inclusive?: boolean
    quantity: number
    unit_price: number
    subtotal?: number
    original_total?: number
  },
  taxIncluded: boolean
) => {
  const total = Number((taxIncluded ? item.original_total : item.subtotal) || 0)
  // Only a price that has its taxes in differs from what is shown without them.
  const isUnitShown = taxIncluded || !item.is_tax_inclusive || !item.quantity

  return { unit: isUnitShown ? item.unit_price : total / item.quantity, total }
}
