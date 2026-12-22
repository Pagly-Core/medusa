import type { ComponentType } from "react"

/**
 * Pagly: where @pagly/storefront registers what Productos and Inventario do
 * with the rows ticked, on globalThis, as it registers its product import.
 * Core draws the checkboxes and the bar; the plugin brings the actions,
 * their dialogs and the change going on, with its own words and data.
 */
export const LIST_BULK_KEY = "__paglyListBulk"

export type ListBulkResource = "product" | "inventory_item"

/** A list's filters, as its route takes them. */
export type ListFilter = Record<string, unknown>

/** What is ticked: rows by id, or every row the filters find but the ones unticked. */
export type ListBulkSelection =
  | { resource: ListBulkResource; ids: string[] }
  | { resource: ListBulkResource; filter: ListFilter; except?: string[] }

export type ListBulkActionsProps = {
  resource: ListBulkResource
  selection: ListBulkSelection
  /** How many rows that is, as the list counts them. */
  count: number
  /** Unticks everything. */
  clear: () => void
}

export type ListBulk = {
  /** The actions, on the right of the selection bar. */
  Actions: ComponentType<ListBulkActionsProps>
  /** The change going on or just ended, above the list. */
  Progress: ComponentType<{ resource: ListBulkResource }>
}

const isComponent = (value: unknown) => typeof value === "function" || (typeof value === "object" && value !== null)

/** The registered actions, or undefined while none are. */
export const registeredListBulk = (): ListBulk | undefined => {
  const registered = (globalThis as Record<string, unknown>)[LIST_BULK_KEY] as Partial<ListBulk> | undefined

  return registered && isComponent(registered.Actions) && isComponent(registered.Progress) ? (registered as ListBulk) : undefined
}

/** What a list's query says besides its filters. */
const NOT_FILTERS = ["limit", "offset", "order", "fields", "is_giftcard"]

const MEASURES = ["weight", "width", "length", "height"]

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (typeof value === "object" && Object.values(value as object).every(isEmpty))

/** The address keeps a range's ends as text; the list's route reads them as numbers. */
const measure = (value: unknown) =>
  typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value).filter(([, end]) => !isEmpty(end)).map(([operator, end]) => [operator, Number(end)]))
    : Number(value)

/**
 * The filters in the query a list is read with, for a bulk change to read
 * the very same rows: without the page, the order and what is not set.
 */
export const listFilter = (query: object): ListFilter =>
  Object.fromEntries(
    Object.entries(query)
      .filter(([key, value]) => !NOT_FILTERS.includes(key) && !isEmpty(value))
      .map(([key, value]) => [key, MEASURES.includes(key) ? measure(value) : value])
  )
