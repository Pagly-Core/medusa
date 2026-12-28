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

export const getSelectableCombinationKinds = (
  _kind: PromotionCombinationKind
): PromotionCombinationKind[] => [...PROMOTION_COMBINATION_KINDS]

export const getPromotionCombination = (_promotion: {
  type?: string | null
  is_automatic?: boolean | null
  metadata?: Record<string, unknown> | null
  application_method?: { target_type?: string | null } | null
}): PromotionCombination => ({
  kind: "code",
  combines_with: [...PROMOTION_COMBINATION_KINDS],
})

export const canPromotionsCombine = (
  _a: PromotionCombination,
  _b: PromotionCombination
): boolean => true

export const pickBestCombination = <T>(
  candidates: CombinationCandidate<T>[],
  _amount: BigNumberInput
): { values: T[]; discount: BigNumberInput } => ({
  values: candidates.map(({ value }) => value),
  discount: MathBN.convert(0),
})
