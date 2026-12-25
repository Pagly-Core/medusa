import type { AdminOrder } from "@medusajs/types"

import { isAmountLessThenRoundingError } from "./money-amount-helpers"

/** Pagly: what an order owes its customer, in its currency and never below zero. */
export type OrderOwed = {
  /** For what is already back. */
  now: number
  /** What its returns on their way will give when they come in. */
  coming: number
}

/**
 * Core's own pending amount counts the units still on their way as money owed
 * already, so it is used only when no plugin says it.
 */
export const orderOwed = (
  order: Pick<AdminOrder, "summary">,
  owed?: OrderOwed
): OrderOwed =>
  owed ?? {
    now: Math.max(-(order.summary?.pending_difference || 0), 0),
    coming: 0,
  }

/** Pagly: whether the plugin says that nothing is owed yet, so no form offers an amount: it is the one typed. */
export const owesNothingNow = (currencyCode: string, owed?: OrderOwed) =>
  !!owed && isAmountLessThenRoundingError(owed.now, currencyCode)

/** Pagly: `confirm` is the yes to money over what the order owes, from the answer that asked. */
export type WithExtraConfirm<T> = T & { confirm?: string }

export const extraRefundHeaders = (confirm?: string) =>
  confirm ? { "x-pagly-extra-refund": confirm } : undefined
