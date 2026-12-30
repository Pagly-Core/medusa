import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import { QueryKey, useQuery, UseQueryOptions } from "@tanstack/react-query"
import { sdk } from "../../lib/queries/sdk"

const REGION_QUERY_KEY = "regions"

export const regionsQueryKeys = {
  list: (query?: Record<string, any>) => [
    REGION_QUERY_KEY,
    query ? query : undefined,
  ],
}

export const useRegions = (
  query?: HttpTypes.FindParams & HttpTypes.AdminRegionFilters,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.PaginatedResponse<{
        regions: HttpTypes.AdminRegion[]
      }>,
      FetchError,
      HttpTypes.PaginatedResponse<{
        regions: HttpTypes.AdminRegion[]
      }>,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: regionsQueryKeys.list(query),
    queryFn: async () => sdk.admin.region.list(query),
    ...options,
  })

  return { ...data, ...rest }
}
