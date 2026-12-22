import type { HttpTypes } from "@medusajs/types"
import type { ComponentType } from "react"

import { TAB_ID_BUDGET } from "../components/layout/pagly-page/tab-ids"
import type { BulkCommandResult, Filter } from "../components/table/data-table"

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

/** An action on the orders ticked in the list, a button of its bulk bar. */
export type OrderListCommand = {
  /** Names it among the list's commands ("prepare"). */
  key: string
  /** Already in the admin's language. */
  label: string
  /**
   * Gets the ticked orders' ids, from every page, in the order they were
   * ticked. Until it ends no command of the bar runs; then those orders are
   * unticked, unless it answers `{ keepSelection: true }`, as when it did
   * nothing because too many were ticked. They also stay when it throws or
   * rejects, which only reaches the console: it says its own errors.
   */
  action: (ids: string[]) => BulkCommandResult | Promise<BulkCommandResult>
  /**
   * The one key that runs it while orders are ticked, shown beside its
   * label. None by default: a barcode scanner types its codes as a keyboard
   * does, so a digit would run it.
   */
  shortcut?: string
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
  /** With any, each order gets a checkbox and the list its bulk bar. */
  commands?: OrderListCommand[]
  /** Why the plugin could not read its filter's ids: the list shows it as its error. */
  error?: Error | null
}

/**
 * The plugin's hook. It keeps `columns` and `filters` the same arrays from
 * render to render (useMemo); the list also keys its columns by id, so new
 * arrays of the same columns don't rebuild the table.
 */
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
  // A tab past the budget sends no ids (`tabIds`), so there is none to meet:
  // the filter's ids alone, as that tab already lists every order.
  const both = tab ? plugin.filter((id) => tab.includes(id)) : plugin
  // The plugin keeps to the budget; past it the address would be too long.
  return both.length ? both.slice(0, TAB_ID_BUDGET) : ["none"]
}

/**
 * What the list fails with: the orders' own error, else the plugin's when it
 * could not read its filter's ids (shown as the list's error, never an
 * endless wait or every order). Null while both answer.
 */
export const orderListError = (
  orders: { isError: boolean; error: unknown },
  extension: OrderListExtension
): unknown => (orders.isError ? orders.error : extension.error ?? null)
