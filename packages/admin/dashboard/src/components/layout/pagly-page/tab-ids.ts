/**
 * Pagly: a tab whose rows the API can't filter is a list of ids read once,
 * sent whole so the API pages, sorts, searches and counts them. An id costs
 * about 45 characters of the address (`id%5B12%5D=order_…&`); 120 of them
 * stay well under the 8 KB a request line gets on the cloud.
 */
export const TAB_ID_BUDGET = 120

/** The ids to ask for, or null when the tab holds more than the budget. */
export const tabIds = (ids: string[] | undefined): string[] | null => {
  if (!ids || ids.length > TAB_ID_BUDGET) return null
  // "none" matches no row: an empty tab.
  return ids.length ? ids : ["none"]
}
