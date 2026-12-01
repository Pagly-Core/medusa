import { QueryClient } from "@tanstack/react-query"

import { HttpTypes } from "@medusajs/types"
import { productsQueryKeys } from "../../../hooks/api/products"
import { sdk } from "../../../lib/client"
import { queryClient } from "../../../lib/query-client"
import { firstPageQuery } from "./list-fields"

// Pagly: the same query the table asks for first (fields with prices and
// types), so the prefetch is what the table reads.
const productsListQuery = () => ({
  queryKey: productsQueryKeys.list(firstPageQuery()),
  queryFn: async () => sdk.admin.product.list(firstPageQuery()),
})

export const productsLoader = (client: QueryClient) => {
  return async () => {
    const query = productsListQuery()

    return (
      queryClient.getQueryData<HttpTypes.AdminProductListResponse>(
        query.queryKey
      ) ?? (await client.fetchQuery(query))
    )
  }
}
