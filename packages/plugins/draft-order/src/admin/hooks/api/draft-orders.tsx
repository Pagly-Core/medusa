import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import { QueryKey, useQuery, UseQueryOptions } from "@tanstack/react-query"
import { sdk } from "../../lib/queries/sdk"

const DRAFT_ORDERS_QUERY_KEY = "draft-orders"

export const draftOrdersQueryKeys = {
  list: (query?: Record<string, any>) => [
    DRAFT_ORDERS_QUERY_KEY,
    "lists",
    query ? { query } : undefined,
  ],
}

export const useDraftOrders = (
  query?: HttpTypes.AdminOrderFilters,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminDraftOrderListResponse,
      FetchError,
      HttpTypes.AdminDraftOrderListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: async () => {
      return await sdk.admin.draftOrder.list(query)
    },
    queryKey: draftOrdersQueryKeys.list(query),
    ...options,
  })

  return { ...data, ...rest }
}
