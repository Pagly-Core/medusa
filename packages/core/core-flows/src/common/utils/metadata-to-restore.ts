/**
 * Pagly: what puts back the `keys` a step wrote on a record's metadata: what
 * each held before, or an empty string, which removes one that wasn't there.
 * Metadata merges, so the keys others wrote since stay as they are.
 */
export const metadataToRestore = (
  before: Record<string, unknown> | null | undefined,
  keys: string[]
): Record<string, unknown> =>
  Object.fromEntries(keys.map((key) => [key, before?.[key] ?? ""]))
