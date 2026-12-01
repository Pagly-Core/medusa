/**
 * Pagly: a tab whose rows the API can't filter is a list of ids read once.
 * Only the page's own ids go in the request (a whole tab's could pass a URL's
 * length on the cloud), and the table counts the tab.
 */
export const pageOfIds = (
  ids: string[] | undefined,
  offset: number | undefined,
  pageSize: number
): { id: string[]; offset: number } | null => {
  if (!ids) return null
  const start = offset ?? 0
  const page = ids.slice(start, start + pageSize)
  // "none" matches no row: an empty tab, or a page past its end.
  return { id: page.length ? page : ["none"], offset: 0 }
}
