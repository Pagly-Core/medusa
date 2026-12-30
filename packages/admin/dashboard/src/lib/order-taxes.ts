type Line = {
  is_tax_inclusive?: boolean
  unit_price?: number
  amount?: number
}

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
}) => {
  const lines = [...(items ?? []), ...(shipping_methods ?? [])]
  // What costs nothing has no taxes to be in it or apart, whatever it says: a
  // return sent for nothing is written as if they were apart.
  const priced = lines.filter(
    ({ unit_price, amount }) => Number(unit_price ?? amount) !== 0
  )

  return (
    !!items?.length &&
    (priced.length ? priced : lines).every(
      ({ is_tax_inclusive }) => is_tax_inclusive
    )
  )
}

/**
 * Pagly: what a line's unit and the whole line cost before discounts, with
 * their taxes or without as the subtotal under them reads.
 */
export const lineAmounts = (
  item: {
    is_tax_inclusive?: boolean
    unit_price: number
    tax_lines?: { rate: number }[] | null
    subtotal?: number
    original_total?: number
  },
  taxIncluded: boolean
) => {
  // From its price: the line's total is only of the units that didn't come back.
  const rate =
    taxIncluded || !item.is_tax_inclusive
      ? 0
      : (item.tax_lines ?? []).reduce((sum, { rate }) => sum + Number(rate), 0)

  return {
    unit: item.unit_price / (1 + rate / 100),
    total: Number((taxIncluded ? item.original_total : item.subtotal) || 0),
  }
}
