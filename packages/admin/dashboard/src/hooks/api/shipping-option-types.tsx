import { FetchError } from "@medusajs/js-sdk"
import { HttpTypes } from "@medusajs/types"
import {
  QueryKey,
  useQuery,
  UseQueryOptions,
} from "@tanstack/react-query"
import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { withSeededOptionType } from "../../lib/seeded-names"

const SHIPPING_OPTION_TYPES_QUERY_KEY = "shipping_option_types" as const
export const shippingOptionTypesQueryKeys = queryKeysFactory(
  SHIPPING_OPTION_TYPES_QUERY_KEY
)

export const useShippingOptionType = (
  id: string,
  query?: HttpTypes.SelectParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminShippingOptionTypeResponse,
      FetchError,
      HttpTypes.AdminShippingOptionTypeResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.admin.shippingOptionType.retrieve(id, query),
    queryKey: shippingOptionTypesQueryKeys.detail(id),
    ...options,
  })
  const { t } = useTranslation()
  const shipping_option_type = useMemo(
    () => data?.shipping_option_type && withSeededOptionType(t, data.shipping_option_type),
    [data?.shipping_option_type, t]
  )

  return { ...data, shipping_option_type, ...rest }
}

export const useShippingOptionTypes = (
  query?: HttpTypes.AdminShippingOptionTypeListParams,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminShippingOptionTypeListResponse,
      FetchError,
      HttpTypes.AdminShippingOptionTypeListResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.admin.shippingOptionType.list(query),
    queryKey: shippingOptionTypesQueryKeys.list(query),
    ...options,
  })
  const { t } = useTranslation()
  const shipping_option_types = useMemo(
    () => data?.shipping_option_types?.map((row) => withSeededOptionType(t, row)),
    [data?.shipping_option_types, t]
  )

  return { ...data, shipping_option_types, ...rest }
}

// Pagly: no create, update or delete hooks; a store only reads the platform's
// shipping option types (Pagly-Core/pagly-app#252).
