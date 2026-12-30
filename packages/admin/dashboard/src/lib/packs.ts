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

/** What a pack costs with its cheapest variants, and with its dearest (`most`). */
type PackPrices = { currency_code: string; price: number; most: number }

type PackProduct = { metadata?: Record<string, unknown> | null }

/** How many packs there are to sell (null: it never runs out) and what they cost, or null for a product that isn't one. */
export const readPack = (
  product: PackProduct
): { available: number | null; prices: PackPrices | null } | null => {
  const mark = record(product.metadata?.pagly_pack)
  if (!mark) {
    return null
  }

  return {
    available: typeof mark.available === "number" ? mark.available : null,
    prices: record(mark.prices) as PackPrices | null,
  }
}

/** From what to what a pack sells, when it is priced in this currency: its own variant only has the least. */
export const packPriceRange = (
  product: PackProduct,
  currency: string
): { min: number; max: number } | null => {
  const prices = readPack(product)?.prices

  return prices?.currency_code?.toLowerCase() === currency.toLowerCase()
    ? { min: prices.price, max: prices.most }
    : null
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

const keyOf = ({ metadata }: Line) => {
  const key = metadata?.pagly_bundle_key
  return typeof key === "string" && key ? key : null
}

const positionOf = ({ metadata }: Line) => Number(metadata?.pagly_bundle_position)

/** The set these lines are, or null when they aren't exactly whole ones: a piece was taken out, or there are more of one. */
const setOf = (key: string, lines: Line[]): LineSet | null => {
  const { pagly_bundle_title: title, pagly_bundle_size: size, pagly_pack_id } =
    lines[0].metadata ?? {}
  const counts = new Map<number, number>()

  for (const line of lines) {
    const sets =
      Number(line.quantity) / Number(line.metadata?.pagly_bundle_unit_quantity)
    counts.set(positionOf(line), (counts.get(positionOf(line)) ?? 0) + sets)
  }

  const [count] = counts.values()

  return typeof title === "string" &&
    title &&
    counts.size === size &&
    count > 0 &&
    Number.isInteger(count) &&
    [...counts.values()].every((other) => other === count)
    ? { key, title, pack: !!pagly_pack_id, count }
    : null
}

/**
 * The lines in their order, with the ones of a whole set together, in the
 * set's own order, where its first one is. A broken set's are like any other.
 */
export const linesBySet = <T extends Line>(
  lines: T[]
): { set: LineSet | null; items: T[] }[] => {
  const byKey = new Map<string, T[]>()
  for (const line of lines) {
    const key = keyOf(line)
    if (key) {
      byKey.set(key, [...(byKey.get(key) ?? []), line])
    }
  }

  return lines.flatMap((line): { set: LineSet | null; items: T[] }[] => {
    const key = keyOf(line)
    const items = key ? byKey.get(key)! : []
    const set = key ? setOf(key, items) : null

    if (!set) {
      return [{ set: null, items: [line] }]
    }

    return items[0] === line
      ? [
          {
            set,
            items: [...items].sort((a, b) => positionOf(a) - positionOf(b)),
          },
        ]
      : []
  })
}
