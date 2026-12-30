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
  credit_lines?:
    | { amount?: unknown; reference?: string | null; reference_id?: string | null }[]
    | null
}

export const REFUNDED_FIELDS =
  "payment_collections.captured_amount,payment_collections.refunded_amount,credit_lines.amount,credit_lines.reference,credit_lines.reference_id"

/** Gift cards and store credit that paid for the order. */
const TOOK = new Set(["gift-card", "store-credit"])
/** Money that went back as store credit or by hand, or what undoes it. A line under the refund's name that adds and undoes nothing gave nothing. */
const gave = ({
  amount,
  reference,
  reference_id,
}: NonNullable<RefundedOrder["credit_lines"]>[number]) =>
  reference === "pagly_return_by_hand" ||
  (reference === "refund" &&
    (Number(amount ?? 0) < 0 || !!reference_id?.endsWith(":undone")))

/**
 * Whether all that was paid for an order went back, whichever way, and
 * nothing of it was prepared. The order still stands, but there is nothing
 * to prepare: no list, step or badge says that there is.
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
  const lines = credit_lines ?? []
  const inCredits = (of: typeof lines) =>
    of.reduce((sum, { amount }) => sum + Number(amount ?? 0), 0)

  const paid =
    inCollections("captured_amount") +
    inCredits(lines.filter(({ reference }) => TOOK.has(reference ?? "")))
  const given = inCollections("refunded_amount") - inCredits(lines.filter(gave))

  return (
    given > 0 &&
    (paid <= given ||
      isAmountLessThenRoundingError(paid - given, currency_code ?? "usd"))
  )
}
