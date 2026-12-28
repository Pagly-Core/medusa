import type { AdminOrder } from "@medusajs/types"

import { isAmountLessThenRoundingError } from "./money-amount-helpers"

type Amount = number | string | null | undefined

/** What of an order says where its money is. The list asks for these (`REFUNDED_FIELDS`). */
export type RefundedOrder = {
  status?: string | null
  currency_code?: string | null
  payment_status?: string | null
  fulfillment_status?: string | null
  payment_collections?:
    | { captured_amount?: Amount; refunded_amount?: Amount }[]
    | null
  credit_lines?: { amount?: unknown; reference?: string | null }[] | null
}

export const REFUNDED_FIELDS =
  "payment_collections.captured_amount,payment_collections.refunded_amount,credit_lines.amount,credit_lines.reference"

/** Gift cards and store credit that paid for the order. */
const TOOK = new Set(["gift-card", "store-credit"])
/** Money that went back as store credit or by hand. */
const GAVE = new Set(["refund", "pagly_return_by_hand"])

/**
 * Whether all that was paid for an order went back, whichever way, and
 * nothing of it was prepared. The order still stands, so nobody should
 * prepare it without being told.
 */
export const isRefundedUnprepared = (
  order: AdminOrder | RefundedOrder
): boolean => {
  const {
    status,
    currency_code,
    fulfillment_status,
    payment_collections,
    credit_lines,
  } = order as RefundedOrder

  if (
    status === "canceled" ||
    status === "draft" ||
    !["not_fulfilled", "canceled"].includes(fulfillment_status ?? "")
  ) {
    return false
  }

  const inCollections = (key: "captured_amount" | "refunded_amount") =>
    (payment_collections ?? []).reduce((sum, one) => sum + Number(one[key] ?? 0), 0)
  const inCredits = (references: Set<string>) =>
    (credit_lines ?? [])
      .filter(({ reference }) => !!reference && references.has(reference))
      .reduce((sum, { amount }) => sum + Number(amount ?? 0), 0)

  const paid = inCollections("captured_amount") + inCredits(TOOK)
  const given = inCollections("refunded_amount") - inCredits(GAVE)

  return (
    given > 0 &&
    (paid <= given ||
      isAmountLessThenRoundingError(paid - given, currency_code ?? "usd"))
  )
}
