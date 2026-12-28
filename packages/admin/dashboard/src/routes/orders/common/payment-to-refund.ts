import type { AdminOrder, AdminPayment } from "@medusajs/types"
import type { TFunction } from "i18next"

import { formatCurrency } from "../../../lib/format-currency"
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
 * Pagly: why a payment can't give an amount back, when it can't: the server
 * refuses more than what is left of it, and no second yes changes that.
 */
export const overPaymentLeft = (
  t: TFunction,
  payment?: AdminPayment | null,
  amount?: number | null
): string | undefined => {
  const left = payment ? Math.max(getRefundableAmount(payment), 0) : 0

  if (!payment || !amount || amount <= left) {
    return undefined
  }

  return left
    ? t("orders.payment.refundOverLeft", {
        amount: formatCurrency(left, payment.currency_code),
      })
    : t("orders.payment.refundNothingLeft")
}
