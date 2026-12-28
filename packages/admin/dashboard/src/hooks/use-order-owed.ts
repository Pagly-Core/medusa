import { FetchError } from "@medusajs/js-sdk"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { sdk } from "../lib/client"
import type { CancelGives } from "../lib/order-cancel"
import { OrderOwed } from "../lib/order-owed"
import { useExtension } from "../providers/extension-provider"

/** How long the page waits for the plugin before going on with what it has. */
const WAIT_MS = 5000

const wait = (ms: number) =>
  new Promise<undefined>((done) => setTimeout(() => done(undefined), ms))

/**
 * What an order owes its customer, from the plugin that keeps its returns
 * (`GET /admin/orders/:id/reversals`). Undefined while it is read, and when no
 * plugin draws them, it never answered or it doesn't say it. A later read that
 * fails keeps the last answer.
 */
export const useOrderOwed = (orderId?: string) => {
  const { getWidgets } = useExtension()
  const [isLate, setIsLate] = useState(false)

  const enabled = !!orderId && !!getWidgets("order.reversals").length

  const { data, isFetched, isLoading, refetch } = useQuery({
    queryKey: ["orders", "detail", orderId, "owed"],
    queryFn: () =>
      sdk.client.fetch<{
        money?: { owed?: OrderOwed; cancel?: CancelGives | null }
      }>(
        `/admin/orders/${orderId}/reversals`
      ),
    enabled,
    retry: (failed, error) =>
      failed < 1 && (error as FetchError).status !== 404,
  })

  useEffect(() => {
    if (!isLoading) {
      return
    }

    const timer = setTimeout(() => setIsLate(true), WAIT_MS)
    return () => {
      clearTimeout(timer)
      setIsLate(false)
    }
  }, [isLoading, orderId])

  const owed = data?.money?.owed

  return {
    owed:
      typeof owed?.now === "number" && typeof owed.coming === "number"
        ? owed
        : undefined,
    /** What canceling the order gives back. */
    cancel: data?.money?.cancel ?? undefined,
    /**
     * The same, read again: a gift card can be spent while the page is open.
     * One that takes too long gives what the page already knew; the server
     * holds the rule either way.
     */
    readCancel: async () => {
      if (!enabled) {
        return undefined
      }
      const read = await Promise.race([refetch(), wait(WAIT_MS)])
      return (read ? read.data : data)?.money?.cancel ?? undefined
    },
    // Only the first read is waited for: reading again after one that failed closes no form.
    isLoading: isLoading && !isFetched && !isLate,
  }
}
