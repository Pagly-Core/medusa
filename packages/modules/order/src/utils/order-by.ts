type OrderBy = Record<string, unknown>

/**
 * Pagly: a list's sort with the id last, so rows that tie on the asked
 * field (orders of one sales channel, of one minute) keep one order from
 * page to page: no order shows twice or is skipped. No sort sorts by id.
 */
export const withIdTiebreak = <T>(orderBy: T | undefined): T | OrderBy => {
  if (!orderBy) {
    return { id: "ASC" }
  }
  if (typeof orderBy !== "object" || Array.isArray(orderBy) || "id" in (orderBy as OrderBy)) {
    return orderBy
  }
  return { ...(orderBy as OrderBy), id: "ASC" }
}
