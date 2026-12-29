import type { ComponentType } from "react"

/**
 * Pagly: where @pagly/storefront registers its Combinaciones section on
 * globalThis, as it registers the media picker. With one registered, Crear
 * promoción shows it under the promotion's fields and saves what it picks in
 * `metadata.combines_with`.
 */
export const PROMOTION_COMBINATIONS_KEY = "__paglyPromotionCombinations"

export type PromotionCombinationsProps = {
  /** The kind of discount this one is, as core's `getPromotionCombination` says it. */
  kind: "code" | "automatic" | "shipping"
  name?: string | null
  percentage?: number | null
  amount?: number | null
  currency_code?: string | null
  /** Undefined until the merchant touches it. */
  value: string[] | undefined
  onChange: (value: string[]) => void
}

/** The registered section, or undefined while none is. */
export const registeredPromotionCombinations = ():
  | ComponentType<PromotionCombinationsProps>
  | undefined => {
  const registered = (globalThis as Record<string, unknown>)[
    PROMOTION_COMBINATIONS_KEY
  ]

  return typeof registered === "function"
    ? (registered as ComponentType<PromotionCombinationsProps>)
    : undefined
}
