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

export type DeliveryEstimate = {
  min_days: number
  max_days: number
  cutoff?: string
  /** Saturdays count as business days for it. */
  saturday?: true
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isDays = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= DELIVERY_ESTIMATE_LIMITS.days

/** A time of day, 00:00 to 23:59. */
const CUTOFF = /^([01]\d|2[0-3]):[0-5]\d$/

const isCutoff = (value: unknown): value is string =>
  typeof value === "string" && CUTOFF.test(value)

/**
 * The estimate an option's metadata holds, or null. A time to order by that
 * is not one is left out. One that may arrive the same day (0 days) is read
 * only with a time to order by: without one, "arrives today" would hold
 * until midnight.
 */
export const deliveryEstimateOf = (
  metadata: unknown
): DeliveryEstimate | null => {
  const kept = isRecord(metadata) ? metadata[DELIVERY_ESTIMATE_KEY] : undefined
  if (
    !isRecord(kept) ||
    !isDays(kept.min_days) ||
    !isDays(kept.max_days) ||
    kept.min_days > kept.max_days
  ) {
    return null
  }
  if (kept.min_days === 0 && !isCutoff(kept.cutoff)) {
    return null
  }
  return {
    min_days: kept.min_days,
    max_days: kept.max_days,
    ...(isCutoff(kept.cutoff) && { cutoff: kept.cutoff }),
    ...(kept.saturday === true && { saturday: true as const }),
  }
}

/**
 * The metadata an option update sends to store an estimate, or to remove it
 * (null: an empty value removes a metadata key). An estimate the reader
 * would not read back is refused rather than stored half.
 */
export const deliveryEstimateMetadata = (
  estimate: DeliveryEstimate | null
): Record<string, DeliveryEstimate | ""> => {
  if (!estimate) {
    return { [DELIVERY_ESTIMATE_KEY]: "" }
  }
  if (estimate.min_days === 0 && !isCutoff(estimate.cutoff)) {
    throw new RangeError(
      "A delivery estimate that may arrive the same day needs a time to order by."
    )
  }
  const kept = deliveryEstimateOf({ [DELIVERY_ESTIMATE_KEY]: estimate })
  if (
    !kept ||
    (estimate.cutoff !== undefined && kept.cutoff !== estimate.cutoff)
  ) {
    throw new RangeError(
      `A delivery estimate is 0 to ${DELIVERY_ESTIMATE_LIMITS.days} business days, the first no more than the last, and a time to order by as HH:MM.`
    )
  }
  return { [DELIVERY_ESTIMATE_KEY]: kept }
}

/** The form's fields: the days and time as typed ("" when empty), and the Saturday switch. */
export type DeliveryEstimateFormValues = {
  delivery_min_days: string
  delivery_max_days: string
  delivery_cutoff: string
  delivery_saturday: boolean
}

/** What is wrong with the fields, as i18n keys by field. */
export type DeliveryEstimateProblems = Partial<
  Record<DeliveryEstimateTextField, string>
>

/** The text fields, which can have problems. */
type DeliveryEstimateTextField = Exclude<
  keyof DeliveryEstimateFormValues,
  "delivery_saturday"
>

const ERRORS = "stockLocations.shippingOptions.fields.delivery.errors"

/** The fields for an option's stored estimate (empty for none). */
export const deliveryEstimateFormValues = (
  metadata: unknown
): DeliveryEstimateFormValues => {
  const estimate = deliveryEstimateOf(metadata)
  return {
    delivery_min_days: estimate ? String(estimate.min_days) : "",
    delivery_max_days: estimate ? String(estimate.max_days) : "",
    delivery_cutoff: estimate?.cutoff ?? "",
    delivery_saturday: estimate?.saturday === true,
  }
}

/** A day field: empty, a count of days, or not one. */
const daysIn = (text: string): number | "" | "invalid" => {
  const trimmed = text.trim()
  if (!trimmed) {
    return ""
  }
  if (!/^\d+$/.test(trimmed)) {
    return "invalid"
  }
  const days = Number(trimmed)
  return isDays(days) ? days : "invalid"
}

/** A time to order by as typed, "9:30" as "09:30"; anything else as it is. */
const cutoffIn = (text: string): string => {
  const trimmed = text.trim()
  return /^\d:[0-5]\d$/.test(trimmed) ? `0${trimmed}` : trimmed
}

/** What is wrong with the fields, by field; empty when they make an estimate or none. */
export const deliveryEstimateProblems = (
  values: DeliveryEstimateFormValues
): DeliveryEstimateProblems => {
  const problems: DeliveryEstimateProblems = {}
  const min = daysIn(values.delivery_min_days)
  const max = daysIn(values.delivery_max_days)
  const cutoff = cutoffIn(values.delivery_cutoff)
  const first = typeof min === "number" ? min : max

  if (min === "invalid") {
    problems.delivery_min_days = `${ERRORS}.days`
  }
  if (max === "invalid") {
    problems.delivery_max_days = `${ERRORS}.days`
  }
  if (typeof min === "number" && typeof max === "number" && max < min) {
    problems.delivery_max_days = `${ERRORS}.order`
  }
  if (cutoff && !isCutoff(cutoff)) {
    problems.delivery_cutoff = `${ERRORS}.cutoff`
  } else if (cutoff && min === "" && max === "") {
    problems.delivery_cutoff = `${ERRORS}.cutoffWithoutDays`
  } else if (first === 0 && !cutoff) {
    problems.delivery_cutoff = `${ERRORS}.sameDayCutoff`
  }

  return problems
}

/**
 * The estimate the fields make, or null when they are empty. One end left
 * empty is the same day as the other. Call only when there are no problems.
 */
export const deliveryEstimateFromForm = (
  values: DeliveryEstimateFormValues
): DeliveryEstimate | null => {
  const min = daysIn(values.delivery_min_days)
  const max = daysIn(values.delivery_max_days)
  const first =
    typeof min === "number" ? min : typeof max === "number" ? max : null
  const last = typeof max === "number" ? max : first

  if (first === null || last === null) {
    return null
  }
  const cutoff = cutoffIn(values.delivery_cutoff)
  return {
    min_days: first,
    max_days: last,
    ...(isCutoff(cutoff) && { cutoff }),
    ...(values.delivery_saturday && { saturday: true as const }),
  }
}

/**
 * Whether the fields differ from what they started as, spaces aside. The
 * Saturday switch counts only with days to go with: alone it makes no
 * estimate, and saving would erase one the form couldn't read.
 */
export const deliveryEstimateChanged = (
  values: DeliveryEstimateFormValues,
  initial: DeliveryEstimateFormValues
): boolean =>
  (["delivery_min_days", "delivery_max_days", "delivery_cutoff"] as const).some(
    (field) => values[field].trim() !== initial[field].trim()
  ) ||
  (deliveryEstimateFromForm(values) !== null &&
    Boolean(values.delivery_saturday) !== Boolean(initial.delivery_saturday))

/** The metadata a new option is created with: its estimate, or none (nothing to remove yet). */
export const deliveryEstimateCreateMetadata = (
  values: DeliveryEstimateFormValues
): Record<string, DeliveryEstimate> | undefined => {
  const estimate = deliveryEstimateFromForm(values)
  return estimate
    ? (deliveryEstimateMetadata(estimate) as Record<string, DeliveryEstimate>)
    : undefined
}
