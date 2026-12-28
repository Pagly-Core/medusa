import type { OrderDetailDTO } from "@medusajs/framework/types"
import {
  defaultCurrencies,
  getEpsilonFromDecimalPrecision,
  isDefined,
  MathBN,
} from "@medusajs/framework/utils"

/**
 * Pagly: the fields a caller asked for, and what an order's statuses go by
 * besides its payment collections and its fulfillments. An order read without
 * them seemed fulfilled whole with only a part prepared. Its total is read
 * apart (`withoutTotal`).
 */
export const withStatusFields = (fields: string[]): string[] => {
  // By their name alone, the single fields added here would be all they get.
  const named = fields.map((field) =>
    /^[+*]?items$/.test(field) ? "items.*" : field
  )
  // The whole of `detail` named beside single fields of the lines isn't read,
  // and one field of it beside whole lines would be all of it they get.
  const isDetailWhole = named.some((field) =>
    /^[+*]?items\.detail(\.\*)?$/.test(field)
  )
  const asked = isDetailWhole ? [...named, "items.*"] : named
  return [
    ...asked,
    "items.quantity",
    "items.raw_quantity",
    "items.is_giftcard",
    asked.includes("*") || asked.includes("items.*")
      ? "items.detail.*"
      : "items.detail.raw_fulfilled_quantity",
  ]
}

/** Pagly: takes off what was read only to know an order's statuses. */
export const withoutUnasked = <T>(order: T, fields: string[]): T => {
  const isAsked = fields.some(
    (field) =>
      field === "*" || field.replace(/^[+*]/, "").split(".")[0] === "items"
  )
  if (!isAsked) {
    delete (order as { items?: unknown }).items
  }
  return order
}

const hasTotal = (order: { total?: unknown }) =>
  isDefined(order.total) && order.total !== null

/**
 * Pagly: the orders whose payment status waits for a total nobody asked for:
 * those with no payment collection. It is read apart, for them alone. Asked
 * with the rest it works out all the totals of every order, and changes the
 * summary that was asked: `pending_difference` is then rounded, and less what
 * is on its way back.
 */
export const withoutTotal = (orders: OrderDetailDTO[]): string[] =>
  orders
    .filter(
      (order) =>
        !order.payment_collections?.length &&
        !hasTotal(order) &&
        !["draft", "canceled"].includes(order.status)
    )
    .map(({ id }) => id)

/** Pagly: sets an order's statuses. `totals`: what was read of those in `withoutTotal`. */
export const setStatuses = (
  order: OrderDetailDTO,
  totals: { id: string; total?: unknown }[] = []
) => {
  const total = totals.find(({ id }) => id === order.id)?.total
  const read = (hasTotal(order) ? order : { ...order, total }) as OrderDetailDTO

  order.payment_status = getLastPaymentStatus(
    read
  ) as OrderDetailDTO["payment_status"]
  order.fulfillment_status = getLastFulfillmentStatus(
    read
  ) as OrderDetailDTO["fulfillment_status"]
}

const currencyEpsilonOf = (order: OrderDetailDTO) =>
  getEpsilonFromDecimalPrecision(
    defaultCurrencies[order.currency_code?.toUpperCase() as string]
      ?.decimal_digits
  )

/**
 * Pagly: whether a placed order has nothing to pay and never had: gift cards
 * or store credit paid it whole, or a promotion made it free. Such an order
 * has no payment collection.
 */
const isNothingToPay = (order: OrderDetailDTO) =>
  !order.payment_collections?.length &&
  hasTotal(order) &&
  !order.is_draft_order &&
  !["draft", "canceled"].includes(order.status) &&
  MathBN.lte(order.total, currencyEpsilonOf(order))

export const getLastPaymentStatus = (order: OrderDetailDTO) => {
  const PaymentStatus = {
    NOT_PAID: "not_paid",
    AWAITING: "awaiting",
    CAPTURED: "captured",
    PARTIALLY_CAPTURED: "partially_captured",
    PARTIALLY_REFUNDED: "partially_refunded",
    REFUNDED: "refunded",
    CANCELED: "canceled",
    REQUIRES_ACTION: "requires_action",
    AUTHORIZED: "authorized",
    PARTIALLY_AUTHORIZED: "partially_authorized",
  }

  // Pagly: an order with nothing to pay is as paid as any.
  if (isNothingToPay(order)) {
    return PaymentStatus.CAPTURED
  }

  const currencyEpsilon = currencyEpsilonOf(order)

  let paymentStatus = {}
  for (const status in PaymentStatus) {
    paymentStatus[PaymentStatus[status]] = 0
  }

  for (const paymentCollection of order.payment_collections) {
    if (
      MathBN.gt(paymentCollection.captured_amount ?? 0, 0) ||
      (isDefined(paymentCollection.amount) &&
        MathBN.eq(paymentCollection.amount, 0))
    ) {
      const isGte = MathBN.lte(
        MathBN.sub(
          paymentCollection.amount,
          paymentCollection.captured_amount as number
        ),
        currencyEpsilon
      )
      paymentStatus[PaymentStatus.CAPTURED] += isGte ? 1 : 0.5
    }

    if (MathBN.gt(paymentCollection.refunded_amount ?? 0, 0)) {
      const isGte = MathBN.lte(
        MathBN.sub(
          paymentCollection.amount,
          paymentCollection.refunded_amount as number
        ),
        currencyEpsilon
      )
      paymentStatus[PaymentStatus.REFUNDED] += isGte ? 1 : 0.5
    }

    paymentStatus[paymentCollection.status] += 1
  }

  const totalPayments = order.payment_collections.length
  const totalPaymentExceptCanceled =
    totalPayments - paymentStatus[PaymentStatus.CANCELED]

  if (paymentStatus[PaymentStatus.REQUIRES_ACTION] > 0) {
    return PaymentStatus.REQUIRES_ACTION
  }

  if (paymentStatus[PaymentStatus.REFUNDED] > 0) {
    if (
      paymentStatus[PaymentStatus.REFUNDED] ===
      paymentStatus[PaymentStatus.CAPTURED]
    ) {
      return PaymentStatus.REFUNDED
    }

    return PaymentStatus.PARTIALLY_REFUNDED
  }

  if (paymentStatus[PaymentStatus.CAPTURED] > 0) {
    if (paymentStatus[PaymentStatus.CAPTURED] === totalPaymentExceptCanceled) {
      return PaymentStatus.CAPTURED
    }

    return PaymentStatus.PARTIALLY_CAPTURED
  }

  if (paymentStatus[PaymentStatus.AUTHORIZED] > 0) {
    if (
      paymentStatus[PaymentStatus.AUTHORIZED] === totalPaymentExceptCanceled
    ) {
      return PaymentStatus.AUTHORIZED
    }

    return PaymentStatus.PARTIALLY_AUTHORIZED
  }

  if (
    paymentStatus[PaymentStatus.CANCELED] > 0 &&
    paymentStatus[PaymentStatus.CANCELED] === totalPayments
  ) {
    return PaymentStatus.CANCELED
  }

  if (paymentStatus[PaymentStatus.AWAITING] > 0) {
    return PaymentStatus.AWAITING
  }

  return PaymentStatus.NOT_PAID
}

export const getLastFulfillmentStatus = (order: OrderDetailDTO) => {
  const FulfillmentStatus = {
    NOT_FULFILLED: "not_fulfilled",
    PARTIALLY_FULFILLED: "partially_fulfilled",
    FULFILLED: "fulfilled",
    PARTIALLY_SHIPPED: "partially_shipped",
    SHIPPED: "shipped",
    DELIVERED: "delivered",
    PARTIALLY_DELIVERED: "partially_delivered",
    CANCELED: "canceled",
  }

  let fulfillmentStatus = {}

  for (const status in FulfillmentStatus) {
    fulfillmentStatus[FulfillmentStatus[status]] = 0
  }

  const statusMap = {
    canceled_at: FulfillmentStatus.CANCELED,
    delivered_at: FulfillmentStatus.DELIVERED,
    shipped_at: FulfillmentStatus.SHIPPED,
    packed_at: FulfillmentStatus.FULFILLED,
  }

  for (const fulfillmentCollection of order.fulfillments) {
    // Note: The order of the statusMap keys is important as we break
    // the loop when we have found a match. The match should be prioritized
    // based on order of precedence of statuses
    for (const key in statusMap) {
      if (fulfillmentCollection[key]) {
        fulfillmentStatus[statusMap[key]] += 1
        break
      }
    }
  }

  const totalFulfillments = order.fulfillments.length
  const totalFulfillmentsExceptCanceled =
    totalFulfillments - fulfillmentStatus[FulfillmentStatus.CANCELED]

  // Pagly: a gift card issues itself, so nobody prepares it or sends it.
  const items = order.items || []
  const toSend = items.filter((item) => !item?.is_giftcard)

  // Whenever there are any unfulfilled items in the order, it should be
  // considered partially_[STATUS] where status is picked up from the hierarchy
  // of statuses
  const hasUnfulfilledItems =
    toSend.filter(
      (i) =>
        isDefined(i?.detail?.raw_fulfilled_quantity) &&
        MathBN.lt(i.detail.raw_fulfilled_quantity, i.raw_quantity)
    ).length > 0

  if (fulfillmentStatus[FulfillmentStatus.DELIVERED] > 0) {
    if (
      fulfillmentStatus[FulfillmentStatus.DELIVERED] ===
        totalFulfillmentsExceptCanceled &&
      !hasUnfulfilledItems
    ) {
      return FulfillmentStatus.DELIVERED
    }

    return FulfillmentStatus.PARTIALLY_DELIVERED
  }

  if (fulfillmentStatus[FulfillmentStatus.SHIPPED] > 0) {
    if (
      fulfillmentStatus[FulfillmentStatus.SHIPPED] ===
        totalFulfillmentsExceptCanceled &&
      !hasUnfulfilledItems
    ) {
      return FulfillmentStatus.SHIPPED
    }

    return FulfillmentStatus.PARTIALLY_SHIPPED
  }

  if (fulfillmentStatus[FulfillmentStatus.FULFILLED] > 0) {
    if (
      fulfillmentStatus[FulfillmentStatus.FULFILLED] ===
        totalFulfillmentsExceptCanceled &&
      !hasUnfulfilledItems
    ) {
      return FulfillmentStatus.FULFILLED
    }

    return FulfillmentStatus.PARTIALLY_FULFILLED
  }

  if (
    fulfillmentStatus[FulfillmentStatus.CANCELED] > 0 &&
    fulfillmentStatus[FulfillmentStatus.CANCELED] === totalFulfillments
  ) {
    return FulfillmentStatus.CANCELED
  }

  // Pagly: an order of gift cards alone is done once it is paid, when they are issued.
  if (
    items.length &&
    !toSend.length &&
    order.status !== "canceled" &&
    ["captured", "partially_refunded", "refunded"].includes(
      getLastPaymentStatus(order)
    )
  ) {
    return FulfillmentStatus.DELIVERED
  }

  return FulfillmentStatus.NOT_FULFILLED
}
