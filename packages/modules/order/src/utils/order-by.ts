type OrderBy = Record<string, unknown>

/**
 * Pagly: a list's sort with the id last, so rows that tie on the asked
 * field (orders of one sales channel, of one minute) keep one order from
 * page to page: no order shows twice or is skipped. No sort sorts by id.
 */
export const withIdTiebreak = <T>(orderBy: T | undefined): T | OrderBy => orderBy ?? { id: "ASC" }
