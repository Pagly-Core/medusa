import { HELD_FOR_KEY } from "../types"

/**
 * Pagly: the payment a cart has now, as its sessions say. A charge with no
 * final answer holds the cart's debits for its session (`holdCartDebits`): its
 * shopper may have paid, so what it holds stays the cart's. A session the
 * cart no longer has holds nothing for it.
 */
type CartWithPayment = {
  payment_collection?: {
    payment_sessions?:
      | ({
          id: string
          status?: string | null
          currency_code?: string | null
        } | null)[]
      | null
  } | null
}

export const CART_PAYMENT_FIELDS = [
  "payment_collection.payment_sessions.id",
  "payment_collection.payment_sessions.status",
  "payment_collection.payment_sessions.currency_code",
]

/** On a debit's metadata: when an attempt last used it again. */
export const REUSED_AT_KEY = "reused_at"

/** Longer than an attempt charges for: a debit it left without a hold is over by then. */
const ATTEMPT_MS = 10 * 60 * 1000

/** Sessions that took nothing and never will. */
const OVER = ["error", "canceled"]
const TAKEN = ["authorized", "captured", "pending_authorization"]

const sessionsOf = (cart: CartWithPayment) =>
  (cart.payment_collection?.payment_sessions ?? []).flatMap((session) =>
    session ? [session] : []
  )

export const openSessionIds = (cart: CartWithPayment): string[] =>
  sessionsOf(cart)
    .filter(({ status }) => !OVER.includes(status ?? ""))
    .map(({ id }) => id)

export const paymentTaken = (cart: CartWithPayment): boolean =>
  sessionsOf(cart).some(({ status }) => TAKEN.includes(status ?? ""))

/**
 * The cart as it is once a refresh is over: core closes the sessions in the
 * currency it moved from right after. For a refresh alone: when the order is
 * placed, one of those may be the charge its shopper paid.
 */
export const withoutMovedSessions = <
  T extends CartWithPayment & { currency_code: string }
>(
  cart: T
): T => ({
  ...cart,
  payment_collection: {
    payment_sessions: sessionsOf(cart).filter(
      ({ currency_code }) =>
        currency_code?.toLowerCase() === cart.currency_code.toLowerCase()
    ),
  },
})

type Debit = {
  metadata?: Record<string, unknown> | null
  created_at?: Date | string | null
}

export const heldForOneOf = (debit: Debit, sessionIds: string[]): boolean =>
  sessionIds.includes(String(debit.metadata?.[HELD_FOR_KEY] ?? ""))

/** Whether one of these payments may be charging with this debit: held for it, or used just now. */
export const mayBeCharging = (debit: Debit, sessionIds: string[]): boolean => {
  if (!sessionIds.length || debit.metadata?.[HELD_FOR_KEY]) {
    return heldForOneOf(debit, sessionIds)
  }
  const usedAt = debit.metadata?.[REUSED_AT_KEY] || debit.created_at || 0
  return Date.now() - new Date(usedAt as string).getTime() < ATTEMPT_MS
}
