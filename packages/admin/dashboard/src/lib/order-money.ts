import type { CancelGives } from "./order-cancel"
import type { OrderOwed } from "./order-owed"
import { queryClient } from "./query-client"

/** How long the page waits for the plugin before going on with what it has. */
export const WAIT_MS = 5000

export const wait = (ms: number) =>
  new Promise<undefined>((done) => setTimeout(() => done(undefined), ms))

export type OrderMoney = {
  money?: { owed?: OrderOwed; cancel?: CancelGives | null }
}

export const owedQueryKey = (orderId?: string) => [
  "orders",
  "detail",
  orderId,
  "owed",
]

/**
 * What canceling the order gives back now, for what a page read before
 * something was refunded. One that fails or takes too long gives what it knew.
 */
export const readGives = async (orderId: string) => {
  const queryKey = owedQueryKey(orderId)
  await Promise.race([
    queryClient.refetchQueries({ queryKey, type: "active" }),
    wait(WAIT_MS),
  ])

  return queryClient.getQueryData<OrderMoney>(queryKey)?.money?.cancel
}
