/** Pagly: an amount as its field gives it; NaN for a text that isn't one. */
export function convertNumber(value?: string | number) {
  return typeof value === "string" ? Number(value) : value
}
