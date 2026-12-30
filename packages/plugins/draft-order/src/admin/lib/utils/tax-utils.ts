type Line = { is_tax_inclusive?: boolean }

/**
 * Pagly: whether a draft's amounts are shown with their taxes, as the order's
 * page decides it: only when every line and every way to ship includes them.
 * Otherwise none is, and the taxes have a row of their own.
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
