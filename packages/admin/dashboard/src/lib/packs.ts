/**
 * Pagly: what `@pagly/storefront` writes of packs, read here so the product
 * and order pages can draw them. A pack is a product with the plugin's mark
 * in its metadata; an order holds its pieces, one line for each, tied by the
 * keys below (`lib/bundles/line.ts` in the plugin writes them).
 */
const record = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** How many packs there are to sell (null: it never runs out), or null for a product that isn't one. */
export const readPack = (product: {
  metadata?: Record<string, unknown> | null
}): { available: number | null } | null => {
  const mark = record(product.metadata?.pagly_pack)
  if (!mark) {
    return null
  }

  return {
    available: typeof mark.available === "number" ? mark.available : null,
  }
}

type Line = {
  quantity: unknown
  metadata?: Record<string, unknown> | null
}

/** Products sold together: a pack, or the ones of a "Comprados juntos" offer. */
export type LineSet = {
  key: string
  title: string
  pack: boolean
  count: number
}

const setOf = ({ quantity, metadata }: Line): LineSet | null => {
  const key = metadata?.pagly_bundle_key
  const title = metadata?.pagly_bundle_title
  const each = Number(metadata?.pagly_bundle_unit_quantity)
  const count = Math.floor(Number(quantity) / each)

  return typeof key === "string" &&
    key &&
    typeof title === "string" &&
    title &&
    each > 0 &&
    count > 0
    ? { key, title, pack: !!metadata?.pagly_pack_id, count }
    : null
}

/** The lines in their order, with the ones of a set together where its first one is. */
export const linesBySet = <T extends Line>(
  lines: T[]
): { set: LineSet | null; items: T[] }[] => {
  const groups: { set: LineSet | null; items: T[] }[] = []

  for (const line of lines) {
    const set = setOf(line)
    const group = set && groups.find((one) => one.set?.key === set.key)
    if (group) {
      group.items.push(line)
      group.set!.count = Math.min(group.set!.count, set.count)
    } else {
      groups.push({ set, items: [line] })
    }
  }

  return groups
}
