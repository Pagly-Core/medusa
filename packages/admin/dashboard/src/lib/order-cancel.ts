import type { AdminPayment } from "@medusajs/types"
import type { TFunction } from "i18next"

import { getAmountLocale, getLocaleAmount } from "./money-amount-helpers"
import { getRefundableAmount } from "./payment"

/**
 * Pagly: what canceling an order does to its money, from the plugin that
 * gives it back (`money.cancel` of `GET /admin/orders/:id/reversals`).
 */
export type CancelGives = {
  /** What goes back, by where it goes. `brand` is a card's as it writes itself. */
  back: {
    to: "payment" | "by_hand" | "gift_card" | "store_credit"
    amount: number
    payment_id: string | null
    brand: string | null
    last4: string | null
  }[]
  /** What stays: gift cards the order bought already paid other orders with it. */
  kept: number
  cards: { orders: { number: string }[] }[]
}

/** "a, b y c", in the admin's language. */
const list = (parts: string[]) => {
  const { ListFormat } = Intl as unknown as {
    ListFormat: new (
      locale: string | undefined,
      options: { type: "conjunction" }
    ) => { format: (parts: string[]) => string }
  }

  return new ListFormat(getAmountLocale(), { type: "conjunction" }).format(
    parts
  )
}

const say = (amount: number, currency: string) =>
  getLocaleAmount(amount, currency, { wholeWithoutCents: true })

/** "De la tarjeta de regalo...": what stays in the store and why, or null. */
export const keptWords = (
  t: TFunction,
  { kept, cards }: CancelGives,
  currency: string
): string | null => {
  if (!(kept > 0)) {
    return null
  }

  const orders = [
    ...new Set(cards.flatMap((card) => card.orders.map(({ number }) => number))),
  ]
  const amount = say(kept, currency)

  return orders.length
    ? t("orders.cancelGives.keptOn", {
        count: orders.length,
        orders: list(orders.map((number) => `#${number}`)),
        amount,
      })
    : t("orders.cancelGives.kept", { amount })
}

/** What the question before canceling says of the money. Null for an order with none to give back. */
export const cancelWords = (
  t: TFunction,
  gives: CancelGives,
  currency: string
): string | null => {
  const kept = keptWords(t, gives, currency)

  if (!gives.back.length && !kept) {
    return null
  }

  const parts = gives.back.map(({ to, amount, brand, last4 }) =>
    to === "payment" && brand && last4
      ? t("orders.cancelGives.part.card", {
          amount: say(amount, currency),
          brand,
          last4,
        })
      : t(`orders.cancelGives.part.${to}`, { amount: say(amount, currency) })
  )

  return [
    parts.length
      ? t("orders.cancelGives.back", { parts: list(parts) })
      : t("orders.cancelGives.nothing"),
    kept,
    t("orders.cancelGives.final"),
  ]
    .filter(Boolean)
    .join(" ")
}

/** What can still go back to a payment: not what the order's gift cards already paid other orders with. */
export const getPaymentLeft = (
  payment: AdminPayment,
  gives?: CancelGives | null
): number => {
  const left = getRefundableAmount(payment)

  return gives && gives.kept > 0
    ? Math.min(
        left,
        gives.back.find(({ payment_id }) => payment_id === payment.id)
          ?.amount ?? 0
      )
    : left
}
