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
 * what was owed, under their reason's words when they have one, and what a cancellation gave back) and by the storefront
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
    // A return that takes such a refund as its own undoes core's line with one of its own, and writes the one core
    // doesn't for money given for units still on their way.
    references: [
      "payment_collection",
      "pagly_return_taken_off",
      "pagly_return_ahead",
    ],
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

type CreditedOrder<T extends CreditLine = CreditLine> = {
  credit_lines?: T[] | null
  payment_collections?:
    | {
        payments?:
          | {
              refunds?:
                | {
                    refund_reason?: { label?: string; code?: string } | null
                  }[]
                | null
            }[]
          | null
      }[]
    | null
}

/**
 * The kind of a line of this order. A refund over what was owed that has a
 * reason carries the reason's words and code in place of core's own
 * reference: it is told by the refunds of the order, and by its code too when
 * those words are also the reference of something else.
 */
const getKindOf = (order: CreditedOrder) => {
  const reasons = (order.payment_collections ?? [])
    .flatMap(({ payments }) => payments ?? [])
    .flatMap(({ refunds }) => refunds ?? [])
    .flatMap(({ refund_reason }) => refund_reason ?? [])

  return ({ amount, reference, reference_id }: CreditLine) => {
    const kind = getCreditKind(reference)
    const isRefund =
      Number(amount) > 0 &&
      reasons.some(
        ({ label, code }) =>
          label === reference && (!kind || code === reference_id)
      )

    return isRefund ? getCreditKind("payment_collection") : kind
  }
}

/** The lines to list one by one, without each pair in which one takes the other back. */
const getStanding = <T extends CreditLine>(creditLines: T[]): T[] => {
  const paired = new Set<T>()

  creditLines.forEach((by) => {
    const line = creditLines.find(
      (one) =>
        !paired.has(one) &&
        one.reference === by.reference &&
        by.reference_id === `${one.reference_id}:undone` &&
        Number(one.amount) === -Number(by.amount)
    )

    if (line) {
      paired.add(line).add(by)
    }
  })

  return creditLines.filter((line) => !paired.has(line))
}

const sum = (creditLines: CreditLine[]) =>
  creditLines.reduce((total, { amount }) => total + Number(amount), 0)

/** Gift cards and store credit spent on the order. */
export const getLoyaltyCredits = <T extends CreditLine>(
  order: CreditedOrder<T>
) => {
  const kindOf = getKindOf(order)

  return getStanding(order.credit_lines ?? []).filter(
    (line) => kindOf(line)?.loyalty
  )
}

export type OrderAdjustment = {
  labelKey: string
  /** What it did to the order's total: below zero, it lowered it. */
  amount: number
}

/** What else changed the order's total, one row for each kind, without those that come to nothing. */
export const getAdjustments = (
  order: CreditedOrder & { currency_code: string; status: string }
): OrderAdjustment[] => {
  const kindOf = getKindOf(order)
  // All of them: what one took back of another comes off by itself.
  const lines = order.credit_lines ?? []
  const rows = CREDIT_KINDS.filter((kind) => !kind.loyalty).map((kind) => ({
    labelKey:
      (order.status === "canceled" && kind.canceledLabelKey) || kind.labelKey,
    lines: lines.filter((line) => kindOf(line) === kind),
  }))
  const other = lines.filter((line) => !kindOf(line))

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
