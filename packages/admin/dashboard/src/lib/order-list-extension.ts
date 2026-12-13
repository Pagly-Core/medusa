import type { HttpTypes } from "@medusajs/types"
import type { ComponentType } from "react"

import { TAB_ID_BUDGET } from "../components/layout/pagly-page/tab-ids"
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

const NONE: OrderListExtension = {}

/**
 * Pagly: what the plugin adds to the order list for the page's address.
 * Nothing without a registered hook. The plugin registers it as its admin
 * loads, before the dashboard renders, so every render calls the same hook.
 */
export const useOrderListExtension = (params: URLSearchParams): OrderListExtension => {
  const registered = (globalThis as Record<string, unknown>)[ORDER_LIST_HOOK_KEY] as UseOrderList | undefined

  return registered?.(params) ?? NONE
}

/**
 * The ids the list asks for: the tab's (`tabIds`), narrowed to the plugin
 * filter's. Undefined asks for every order; null asks for nothing yet,
 * while the plugin's ids load, so the whole list never flashes; "none"
 * matches no order.
 */
export const narrowedIds = (
  tab: string[] | undefined,
  plugin: string[] | null | undefined
): string[] | null | undefined => {
  if (plugin === undefined) {
    return tab
  }
  if (plugin === null) {
    return null
  }
  const both = tab ? plugin.filter((id) => tab.includes(id)) : plugin
  // The plugin keeps to the budget; past it the address would be too long.
  return both.length ? both.slice(0, TAB_ID_BUDGET) : ["none"]
}

export const orderListError = (_orders: { isError: boolean; error: unknown }, _extension: OrderListExtension): unknown => null
