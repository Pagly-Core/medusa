import type { AdminOrder, AdminPayment } from "@medusajs/types"
import type { TFunction } from "i18next"

import { formatCurrency } from "../../../lib/format-currency"
import { CancelGives } from "../../../lib/order-cancel"
import { getDecimalDigits } from "../../../lib/money-amount-helpers"
import { getPaymentsFromOrder } from "../../../lib/orders"
import { getRefundableAmount, getRefundablePayments } from "../../../lib/payment"

/**
 * Pagly: the payment a refund starts with: the one its address names, or the
 * only one with money left. Among several, somebody chooses.
 */
export const getPaymentToRefund = (
  order: AdminOrder,
  linkedId?: string | null
): AdminPayment | undefined => {
  const linked = getPaymentsFromOrder(order).find(({ id }) => id === linkedId)
  const refundable = getRefundablePayments(order)

  return linked ?? (refundable.length === 1 ? refundable[0] : undefined)
}

/**
 * Pagly: the most an order can still give back, when a gift card it bought
 * was spent: the server's rule is one for the whole order, whichever payment
 * or saldo it goes by. Undefined when no card was.
 */
const mostBack = (
  currency: string,
  gives?: CancelGives | null
): number | undefined =>
  gives && gives.kept > 0
    ? // In whole cents: 0.1 and 0.2 are 0.3.
      Number(
        gives.back
          .reduce((sum, { amount }) => sum + amount, 0)
          .toFixed(getDecimalDigits(currency))
      )
    : undefined

/**
 * Pagly: why a payment can't give an amount back, when it can't: the server
 * refuses more than what is left of it, and no second yes changes that. What
 * a gift card of the order already paid somewhere else isn't left (`gives`).
 */
export const overPaymentLeft = (
  t: TFunction,
  payment?: AdminPayment | null,
  amount?: number | null,
  gives?: CancelGives | null
): string | undefined => {
  const left = payment
    ? Math.max(
        Math.min(
          getRefundableAmount(payment),
          mostBack(payment.currency_code, gives) ?? Infinity
        ),
        0
      )
    : 0

  if (!payment || !amount || amount <= left) {
    return undefined
  }

  return left
    ? t("orders.payment.refundOverLeft", {
        amount: formatCurrency(left, payment.currency_code),
      })
    : t("orders.payment.refundNothingLeft")
}

/**
 * Pagly: why an order can't give an amount as store credit, when it can't.
 * Only a spent gift card sets a most; over what is owed the server asks.
 */
export const overCreditLeft = (
  t: TFunction,
  currency: string,
  gives?: CancelGives | null,
  amount?: number | null
): string | undefined => {
  const left = mostBack(currency, gives)

  if (left === undefined || !amount || amount <= left) {
    return undefined
  }

  return left
    ? t("orders.creditLines.giveOverLeft", {
        amount: formatCurrency(left, currency),
      })
    : t("orders.creditLines.giveNothingLeft")
}
