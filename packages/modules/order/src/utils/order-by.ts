type OrderBy = Record<string, unknown>

/**
 * Pagly: a list's sort with the id last, so rows that tie on the asked
 * field (orders of one sales channel, of one minute) keep one order from
 * page to page: no order shows twice or is skipped. No sort sorts by id;
 * a list of sorts gets the id as its last entry.
 */
export const withIdTiebreak = <T>(orderBy: T | undefined): T | OrderBy => {
  if (!orderBy) {
    return { id: "ASC" }
  }
  if (Array.isArray(orderBy)) {
    const byId = orderBy.some((entry) => entry && typeof entry === "object" && "id" in entry)
    return (byId ? orderBy : [...orderBy, { id: "ASC" }]) as T
  }
  if (typeof orderBy !== "object" || "id" in (orderBy as OrderBy)) {
    return orderBy
  }
  return { ...(orderBy as OrderBy), id: "ASC" }
}
