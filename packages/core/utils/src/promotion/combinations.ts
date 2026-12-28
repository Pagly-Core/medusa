import { BigNumberInput } from "@medusajs/types"
import { MathBN } from "../totals/math"

// Pagly: which discounts combine. Each promotion says which kinds of discount
// it combines with (`metadata.combines_with`), and two combine only when both
// allow it.

export const PROMOTION_COMBINATION_KINDS = [
  "code",
  "automatic",
  "volume",
  "bundle",
  "bank",
  "shipping",
] as const

export type PromotionCombinationKind =
  (typeof PROMOTION_COMBINATION_KINDS)[number]

export type PromotionCombination = {
  kind: PromotionCombinationKind
  combines_with: PromotionCombinationKind[]
}

export type CombinationCandidate<T> = {
  value: T
  combination: PromotionCombination
  /** What it takes off when `remaining` is left to pay. */
  discount: (remaining: BigNumberInput) => BigNumberInput
}

// One line gets at most one offer, a cart at most one bank promotion, and a
// shipping method one free shipping: these pairs never combine.
const NEVER_COMBINE: Record<
  PromotionCombinationKind,
  readonly PromotionCombinationKind[]
> = {
  code: [],
  automatic: [],
  volume: ["volume", "bundle"],
  bundle: ["volume", "bundle"],
  bank: ["bank"],
  shipping: ["shipping"],
}

/** The kinds a merchant can let a discount of this kind combine with. */
export const getSelectableCombinationKinds = (
  kind: PromotionCombinationKind
): PromotionCombinationKind[] =>
  PROMOTION_COMBINATION_KINDS.filter(
    (other) => !NEVER_COMBINE[kind].includes(other)
  )

/**
 * What a discount combines with before the merchant chooses: free shipping
 * only, and free shipping with every discount.
 */
export const getDefaultCombinesWith = (
  kind: PromotionCombinationKind
): PromotionCombinationKind[] =>
  kind === "shipping" ? getSelectableCombinationKinds(kind) : ["shipping"]

/** A saved choice as the rules read it. Anything but a list is no choice. */
export const readCombinesWith = (
  kind: PromotionCombinationKind,
  value: unknown
): PromotionCombinationKind[] =>
  Array.isArray(value)
    ? getSelectableCombinationKinds(kind).filter((other) =>
        value.includes(other)
      )
    : getDefaultCombinesWith(kind)

const getKind = (promotion: {
  type?: string | null
  is_automatic?: boolean | null
  metadata?: Record<string, unknown> | null
  application_method?: { target_type?: string | null } | null
}): PromotionCombinationKind => {
  if (promotion.type === "bank") {
    return "bank"
  }
  if (promotion.type === "offer") {
    return promotion.metadata?.combination_kind === "bundle"
      ? "bundle"
      : "volume"
  }
  if (promotion.application_method?.target_type === "shipping_methods") {
    return "shipping"
  }
  return promotion.is_automatic ? "automatic" : "code"
}

export const getPromotionCombination = (
  promotion: Parameters<typeof getKind>[0]
): PromotionCombination => {
  const kind = getKind(promotion)
  return {
    kind,
    combines_with: readCombinesWith(kind, promotion.metadata?.combines_with),
  }
}

/** Both have to allow it. */
export const canPromotionsCombine = (
  a: PromotionCombination,
  b: PromotionCombination
): boolean =>
  a.combines_with.includes(b.kind) && b.combines_with.includes(a.kind)

type DiscountedCart = {
  items?:
    | ({ adjustments?: ({ code?: string | null } | null)[] | null } | null)[]
    | null
  promotions?:
    | ((Parameters<typeof getKind>[0] & { code?: string | null }) | null)[]
    | null
}

/**
 * Whether a cart can ship free over an amount: every discount its items have
 * combines with free shipping, and the store's free shipping
 * (`freeShippingCombinesWith`, its saved choice) with it. If one doesn't, the
 * discount stays and the shipping is charged. A code that waits on the cart
 * without a discount holds nothing.
 */
export const combinesWithFreeShipping = (
  cart: DiscountedCart | null | undefined,
  freeShippingCombinesWith: unknown
): boolean => {
  const applied = new Set(
    (cart?.items ?? []).flatMap((item) =>
      (item?.adjustments ?? []).map((adjustment) => adjustment?.code)
    )
  )
  const freeShipping: PromotionCombination = {
    kind: "shipping",
    combines_with: readCombinesWith("shipping", freeShippingCombinesWith),
  }

  return (cart?.promotions ?? []).every(
    (promotion) =>
      !promotion?.code ||
      !applied.has(promotion.code) ||
      canPromotionsCombine(getPromotionCombination(promotion), freeShipping)
  )
}

/**
 * The set of discounts that takes the most off `amount`, among those where
 * every two combine. They apply in the order given, each on what the ones
 * before it left. Of two sets that take off the same, the first one wins.
 */
export const pickBestCombination = <T>(
  candidates: CombinationCandidate<T>[],
  amount: BigNumberInput
): { values: T[]; discount: BigNumberInput } => {
  const useful = candidates.filter(({ discount }) =>
    MathBN.gt(discount(amount), 0)
  )
  let best: { values: T[]; discount: BigNumberInput } = {
    values: [],
    discount: MathBN.convert(0),
  }

  const weigh = (indexes: number[]) => {
    let remaining = MathBN.convert(amount)
    const chosen = [...indexes].sort((a, b) => a - b).map((i) => useful[i])
    for (const { discount } of chosen) {
      remaining = MathBN.sub(
        remaining,
        MathBN.min(discount(remaining), remaining)
      )
    }
    const total = MathBN.sub(amount, remaining)
    if (MathBN.gt(total, best.discount)) {
      best = { values: chosen.map(({ value }) => value), discount: total }
    }
  }

  // A discount never makes the total go up, so only the sets that can't take
  // one more are weighed (Bron-Kerbosch).
  const combines = useful.map((a, i) =>
    useful.map(
      (b, j) => i !== j && canPromotionsCombine(a.combination, b.combination)
    )
  )
  const grow = (chosen: number[], open: number[], seen: number[]) => {
    if (!open.length) {
      if (!seen.length) {
        weigh(chosen)
      }
      return
    }
    const pivot = [...open, ...seen].reduce((most, i) =>
      open.filter((j) => combines[i][j]).length >
      open.filter((j) => combines[most][j]).length
        ? i
        : most
    )
    let rest = open
    let done = seen
    for (const i of open.filter((j) => !combines[pivot][j])) {
      grow(
        [...chosen, i],
        rest.filter((j) => combines[i][j]),
        done.filter((j) => combines[i][j])
      )
      rest = rest.filter((j) => j !== i)
      done = [...done, i]
    }
  }
  if (useful.length) {
    grow(
      [],
      useful.map((_, i) => i),
      []
    )
  }

  return best
}
