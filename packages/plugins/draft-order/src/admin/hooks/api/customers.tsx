import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import { QueryKey, UseQueryOptions, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/queries/sdk"

const CUSTOMER_QUERY_KEY = "customers"

export const customersQueryKeys = {
  list: (query?: Record<string, any>) => [
    CUSTOMER_QUERY_KEY,
    query ? query : undefined,
  ],
}

export const useCustomers = (
  query?: HttpTypes.AdminCustomerFilters,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminCustomerListResponse,
      FetchError,
      HttpTypes.AdminCustomerListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: customersQueryKeys.list(query),
    queryFn: async () => sdk.admin.customer.list(query),
    ...options,
  })

  return { ...data, ...rest }
}
