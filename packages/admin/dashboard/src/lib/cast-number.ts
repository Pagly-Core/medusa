/**
 * Helper function to cast a z.union([z.number(), z.string()]) to a number.
 * Pagly: of a value its field already read (`readNumber`), never a typed text.
 */
export const castNumber = (number: number | string) => {
  return typeof number === "string" ? Number(number) : number
}
