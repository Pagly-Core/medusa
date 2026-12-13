import type { HttpTypes } from "@medusajs/types"
import type { ComponentType } from "react"

import type { Filter } from "../components/table/data-table"

/**
 * Pagly: where @pagly/storefront registers the hook that adds its columns
 * and filters to the order list (Pedidos), on globalThis, as it registers
 * its hidden-nav hook. Core takes no dependency on the plugin: the plugin's
 * hook brings its own words and reads its own data.
 */
export const ORDER_LIST_HOOK_KEY = "__paglyUseOrderList"

export type OrderListColumn = {
  id: string
  /** The column's heading, already in the admin's language. */
  header: string
  Cell: ComponentType<{ order: HttpTypes.AdminOrder }>
}

export type OrderListExtension = {
  /** More order `fields` the list asks for, for the plugin's columns. */
  fields?: string
  columns?: OrderListColumn[]
  /** More filters for the list's filter menu, keyed by their URL parameter. */
  filters?: Filter[]
  /**
   * The orders the plugin's filters narrow the list to, at most
   * `TAB_ID_BUDGET`: undefined while none of its filters is set, null while
   * the ids load.
   */
  ids?: string[] | null
  /** The URL values of the plugin's filters, so the list knows it is filtered. */
  query?: Record<string, string | undefined>
}

export type UseOrderList = (params: URLSearchParams) => OrderListExtension

export const useOrderListExtension = (_params: URLSearchParams): OrderListExtension => ({})

export const narrowedIds = (
  _tab: string[] | undefined,
  _plugin: string[] | null | undefined
): string[] | null | undefined => undefined
