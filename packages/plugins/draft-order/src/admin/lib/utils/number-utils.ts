/** Pagly: an amount as its field gives it; NaN for a text that isn't one. */
export function convertNumber(value?: string | number) {
  return typeof value === "string" ? Number(value) : value
}

/**
 * Pagly: the amount a price field has, or undefined when it is empty. Zero is an
 * amount: left out, the shipping option's price is charged instead.
 */
export function customAmountOf(value?: string | number) {
  return value === "" ? undefined : convertNumber(value)
}
