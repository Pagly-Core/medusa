import { useQuery } from "@tanstack/react-query"

import { sdk } from "../lib/client"
import { OrderOwed } from "../lib/order-owed"
import { useExtension } from "../providers/extension-provider"

/**
 * What an order owes its customer, from the plugin that keeps its returns
 * (`GET /admin/orders/:id/reversals`). Undefined while it is read, and when no
 * plugin draws them, it doesn't answer or it doesn't say it.
 */
export const useOrderOwed = (orderId?: string) => {
  const { getWidgets } = useExtension()

  const { data, isError, isLoading } = useQuery({
    queryKey: ["orders", "detail", orderId, "owed"],
    queryFn: () =>
      sdk.client.fetch<{ money?: { owed?: OrderOwed } }>(
        `/admin/orders/${orderId}/reversals`
      ),
    enabled: !!orderId && !!getWidgets("order.reversals").length,
    retry: false,
  })

  const owed = isError ? undefined : data?.money?.owed

  return {
    owed:
      typeof owed?.now === "number" && typeof owed.coming === "number"
        ? owed
        : undefined,
    isLoading,
  }
}
