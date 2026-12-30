type Metadata = Record<string, unknown> | null | undefined

/**
 * Pagly: the metadata that undoes a step's `written`, given what the record
 * held `before`. Metadata merges, so it is each key the step wrote with what
 * it held, or an empty string, which removes one that wasn't there: the keys
 * others wrote since stay as they are. A `null` cleared the column, so then
 * it is all that was there. Undefined when the step wrote none.
 */
export const metadataToRestore = (
  before: Metadata,
  written: Metadata
): Record<string, unknown> | undefined => {
  if (written === null) {
    return before ?? undefined
  }

  const keys = Object.keys(written ?? {})
  return keys.length
    ? Object.fromEntries(keys.map((key) => [key, before?.[key] ?? ""]))
    : undefined
}
