import { OrderCreditLineDTO } from "@medusajs/types"

import { isAmountLessThenRoundingError } from "../../../../../lib/money-amount-helpers"

type CreditLine = Pick<
  OrderCreditLineDTO,
  "amount" | "metadata" | "reference" | "reference_id"
>

/**
 * Pagly: what names a kind of credit line on the order's page. A positive
 * line takes its amount off the order's total, a negative one adds to it.
 */
export type CreditKind = {
  /** The credit lines `reference`s this kind names. Two that undo each other are one kind, which says what is left. */
  references: string[]
  /** The translation key of the line's name. */
  labelKey: string
  /** Its name on a canceled order, when it is another. */
  canceledLabelKey?: string
  /** What follows the name, such as a gift card's last four characters. */
  detail?: (creditLine: Pick<CreditLine, "metadata">) => string | undefined
  /** What paid for the order besides its payments: gift cards and store credit share one row of the totals, opened to see each. */
  loyalty?: boolean
  /** A negative line of this kind is money that went back to the customer outside the payments. */
  givesBack?: boolean
}

const label = (key: string) => `orders.creditLines.kinds.${key}`

/**
 * Pagly: the credit lines written today, by the loyalty plugin's cart refresh
 * (gift cards and store credit spent on the order), by the admin's "refund
 * as store credit", by core (`payment_collection`: what refunds gave over
 * what was owed, and what a cancellation gave back) and by the storefront
 * plugin's returns.
 */
export const CREDIT_KINDS: CreditKind[] = [
  {
    references: ["gift-card"],
    labelKey: label("giftCard"),
    loyalty: true,
    detail: (creditLine) => {
      const last4 = creditLine.metadata?.code_last4

      return typeof last4 === "string" && last4 ? `•••• ${last4}` : undefined
    },
  },
  {
    references: ["store-credit"],
    labelKey: label("storeCredit"),
    loyalty: true,
  },
  {
    references: ["refund"],
    labelKey: label("refund"),
    givesBack: true,
  },
  {
    // A return that takes such a refund as its own undoes core's line with one of its own.
    references: ["payment_collection", "pagly_return_taken_off"],
    labelKey: label("refundedApart"),
    canceledLabelKey: label("refunded"),
  },
  {
    references: ["pagly_return_shipping"],
    labelKey: label("shippingRefunded"),
  },
  {
    references: ["pagly_return_covered"],
    labelKey: label("storePaid"),
  },
  {
    references: ["pagly_return_kept"],
    labelKey: label("notRefunded"),
  },
  {
    references: ["pagly_return_by_hand"],
    labelKey: label("refundedByHand"),
    givesBack: true,
  },
  {
    references: ["pagly_order_cancelled"],
    labelKey: label("cancellation"),
  },
]

/** The name of a line no kind knows. */
export const OTHER_CREDIT_LABEL = label("other")

export const getCreditKind = (
  reference?: string | null
): CreditKind | undefined =>
  CREDIT_KINDS.find((kind) => !!reference && kind.references.includes(reference))

/** The lines nobody took back: one is taken back by its opposite, which names it. */
const getStanding = <T extends CreditLine>(creditLines: T[]): T[] => {
  const isTakenBack = (line: T, by: T) =>
    line.reference === by.reference &&
    by.reference_id === `${line.reference_id}:undone`

  return creditLines.filter(
    (line) =>
      !creditLines.some(
        (other) => isTakenBack(line, other) || isTakenBack(other, line)
      )
  )
}

const sum = (creditLines: CreditLine[]) =>
  creditLines.reduce((total, { amount }) => total + Number(amount), 0)

/** Gift cards and store credit spent on the order. */
export const getLoyaltyCredits = <T extends CreditLine>(creditLines: T[]) =>
  getStanding(creditLines).filter(
    ({ reference }) => getCreditKind(reference)?.loyalty
  )

export type OrderAdjustment = {
  labelKey: string
  /** What it did to the order's total: below zero, it lowered it. */
  amount: number
}

/** What else changed the order's total, one row for each kind, without those that come to nothing. */
export const getAdjustments = (order: {
  credit_lines?: CreditLine[] | null
  currency_code: string
  status: string
}): OrderAdjustment[] => {
  const lines = getStanding(order.credit_lines ?? [])
  const rows = CREDIT_KINDS.filter((kind) => !kind.loyalty).map((kind) => ({
    labelKey:
      (order.status === "canceled" && kind.canceledLabelKey) || kind.labelKey,
    lines: lines.filter(({ reference }) => getCreditKind(reference) === kind),
  }))
  const other = lines.filter(({ reference }) => !getCreditKind(reference))

  return [...rows, { labelKey: OTHER_CREDIT_LABEL, lines: other }]
    .map(({ labelKey, lines }) => ({ labelKey, amount: -sum(lines) }))
    .filter(
      ({ amount }) => !isAmountLessThenRoundingError(amount, order.currency_code)
    )
}

/**
 * The lines to show among the payments: money that went back and that no
 * payment says. The rest only put the order's total right, and one nobody
 * knows is shown with a neutral name.
 */
export const getCreditsGivenBack = <T extends CreditLine>(creditLines: T[]) =>
  getStanding(creditLines).filter(({ amount, reference }) => {
    const kind = getCreditKind(reference)

    return Number(amount) < 0 && (!kind || !!kind.givesBack)
  })
