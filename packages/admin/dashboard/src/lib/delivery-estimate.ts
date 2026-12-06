/**
 * Pagly: how long a shipping option takes to arrive, as the merchant tells
 * it: a range of business days and, optionally, the time an order has to be
 * placed by to count that day. Kept in the option's metadata under
 * `DELIVERY_ESTIMATE_KEY`; the storefront turns it into days ("Llega el
 * miércoles").
 *
 * A copy of `@pagly/assistant-contract`'s `delivery-estimate.ts` (the key,
 * the limits, the reader and the writer), which core can't import. The spec
 * pins it to the contract's values.
 */
export const DELIVERY_ESTIMATE_KEY = "delivery"

export const DELIVERY_ESTIMATE_LIMITS = { days: 60 } as const

export type DeliveryEstimate = { min_days: number; max_days: number; cutoff?: string }

/** The estimate an option's metadata holds, or null. */
export const deliveryEstimateOf = (_metadata: unknown): DeliveryEstimate | null => null

/** The metadata an option update sends to store an estimate, or to remove it (null). */
export const deliveryEstimateMetadata = (_estimate: DeliveryEstimate | null): Record<string, DeliveryEstimate | ""> => ({})

/** The form's three fields: text as typed, "" when empty. */
export type DeliveryEstimateFormValues = {
  delivery_min_days: string
  delivery_max_days: string
  delivery_cutoff: string
}

/** What is wrong with the fields, as i18n keys by field. */
export type DeliveryEstimateProblems = Partial<Record<keyof DeliveryEstimateFormValues, string>>

/** The fields for an option's stored estimate (empty for none). */
export const deliveryEstimateFormValues = (_metadata: unknown): DeliveryEstimateFormValues => ({
  delivery_min_days: "",
  delivery_max_days: "",
  delivery_cutoff: "",
})

/** What is wrong with the fields, by field; empty when they make an estimate or none. */
export const deliveryEstimateProblems = (_values: DeliveryEstimateFormValues): DeliveryEstimateProblems => ({})

/** The estimate the fields make, or null when they are empty. Call only when there are no problems. */
export const deliveryEstimateFromForm = (_values: DeliveryEstimateFormValues): DeliveryEstimate | null => null

/** The metadata a new option is created with: its estimate, or none (nothing to remove yet). */
export const deliveryEstimateCreateMetadata = (_values: DeliveryEstimateFormValues): Record<string, DeliveryEstimate> | undefined =>
  undefined
