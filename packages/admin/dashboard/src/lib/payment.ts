import {
  AdminOrder,
  AdminPayment,
  AdminPaymentCollection,
} from "@medusajs/types"

import { getDecimalDigits } from "./money-amount-helpers"
import { getPaymentsFromOrder } from "./orders"

export const getTotalCaptured = (
  paymentCollections: AdminPaymentCollection[]
) =>
  paymentCollections.reduce((acc, paymentCollection) => {
    acc =
      acc +
      ((paymentCollection.captured_amount as number) -
        (paymentCollection.refunded_amount as number))
    return acc
  }, 0)

export const getTotalPending = (paymentCollections: AdminPaymentCollection[]) =>
  paymentCollections
    .filter((pc) => pc.status !== "canceled")
    .reduce((acc, paymentCollection) => {
      acc +=
        (paymentCollection.amount as number) -
        (paymentCollection.captured_amount as number)

      return acc
    }, 0)

/** Pagly: what is left to give back of a payment. */
export const getRefundableAmount = (payment: AdminPayment) => {
  const left = (payment.refunds ?? []).reduce(
    (sum, refund) => sum - (refund.amount as number),
    payment.amount as number
  )

  return Number(left.toFixed(getDecimalDigits(payment.currency_code)))
}

/** Pagly: the order's payments with money left to give back. */
export const getRefundablePayments = (order: AdminOrder) =>
  getPaymentsFromOrder(order).filter(
    (payment) =>
      !!payment.captured_at &&
      !payment.canceled_at &&
      getRefundableAmount(payment) > 0
  )
