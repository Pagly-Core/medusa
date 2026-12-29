/**
 * Pagly: the key each refund of an order was sent with, until its answer
 * comes. Sent again with the same key, the server gives the money once, so it
 * is kept where a reload or another tab finds it. Nothing of the customer's is
 * in it.
 */
export type SentRefund = {
  key: string
  kind: "refund" | "credit_line"
  /** The payment it takes the money from; null for one given as saldo. */
  payment_id: string | null
  amount: number
  at: number
  /** Whether nobody knows if it was made: it was sent, and no answer came. */
  unknown: boolean
}
export type RefundPress = Pick<SentRefund, "kind" | "payment_id" | "amount">

/** The same amount a day later is somebody else's idea. */
const KEPT_FOR = 24 * 60 * 60 * 1000
const nameOf = (orderId: string) => `pagly.refunds:${orderId}`

/** For a browser that keeps nothing, or no more: what is here is newer than what it has. */
const inMemory = new Map<string, string>()

const read = (orderId: string): SentRefund[] => {
  let kept: string | null | undefined = inMemory.get(nameOf(orderId))
  try {
    kept ??= localStorage.getItem(nameOf(orderId))
  } catch {
    // Nothing was kept.
  }
  try {
    const all = JSON.parse(kept ?? "[]") as SentRefund[]
    return all.filter(({ at }) => Date.now() - at < KEPT_FOR)
  } catch {
    return []
  }
}

const write = (orderId: string, all: SentRefund[]) => {
  const name = nameOf(orderId)
  inMemory.delete(name)
  try {
    if (all.length) {
      localStorage.setItem(name, JSON.stringify(all))
    } else {
      localStorage.removeItem(name)
    }
  } catch {
    inMemory.set(name, JSON.stringify(all))
  }
}

export const isSamePress = (a: RefundPress, b: RefundPress) =>
  a.kind === b.kind && a.payment_id === b.payment_id && a.amount === b.amount

/** The one this press was sent as before, when it is still to be answered or was refused. */
export const sentRefundOf = (orderId: string, press: RefundPress) =>
  read(orderId).find((one) => isSamePress(one, press))

/** The other ones nobody knows about. */
export const unknownRefunds = (orderId: string, press: RefundPress) =>
  read(orderId).filter((one) => one.unknown && !isSamePress(one, press))

export const keepRefund = (orderId: string, sent: SentRefund) =>
  write(orderId, [
    ...read(orderId).filter(({ key }) => key !== sent.key),
    sent,
  ])

export const forgetRefund = (orderId: string, sent: Pick<SentRefund, "key">) =>
  write(
    orderId,
    read(orderId).filter(({ key }) => key !== sent.key)
  )

/** `crypto.randomUUID` isn't there on a page without https. */
export const newRefundKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")
