import {
  currencySigns,
  isUnread,
  readForForm,
  unreadText,
  type NumberFieldOptions,
} from "@medusajs/ui"

import { currencies } from "../../lib/data/currencies"
import { DataGridColumnType } from "./types"

/**
 * Pagly: how a grid's numbers are read. A cell that is typed in and one that
 * is pasted on take their options from the same place, the column.
 */

/**
 * Inventory quantities can be fractional, e.g. when stock is held in a unit of
 * measure that is sold in fractions of itself. Four decimals covers the common
 * cases (quarters, eighths, sixteenths) without inviting float noise.
 */
export const QUANTITY: NumberFieldOptions = { decimals: 4 }

/** An amount in a currency: its decimals, and its sign written beside it. */
export const amountIn = (code: string): NumberFieldOptions => {
  const currency = currencies[code.toUpperCase()]

  return {
    decimals: currency?.decimal_digits ?? 2,
    signs: currencySigns(
      code,
      currency?.symbol ?? "",
      currency?.symbol_native ?? ""
    ),
  }
}

export type NumberCell = {
  type: DataGridColumnType
  number?: NumberFieldOptions
}

export const numberOptionsOf = ({ type, number }: NumberCell) =>
  number ?? (type === "togglable-number" ? QUANTITY : { decimals: 0 })

const readNumberFor = (text: string, cell: NumberCell) => {
  const value = readForForm(text, numberOptionsOf(cell))
  return value === "" || isUnread(value) ? value : Number(value)
}

/** A toggleable cell as the grid itself copies it. */
const cellFrom = (text: string) => {
  try {
    const value = JSON.parse(text)
    return value && typeof value === "object" && "quantity" in value
      ? value
      : null
  } catch {
    return null
  }
}

/** A text pasted on a cell, as its form keeps it. */
export const readCell = (text: string, cell: NumberCell) => {
  if (cell.type === "number") {
    return readNumberFor(text, cell)
  }
  if (cell.type === "togglable-number") {
    return cellFrom(text) ?? { quantity: readNumberFor(text, cell) }
  }
  return text
}

/** A cell as it is copied, which `readCell` reads back the same. */
export const copyCell = (value: unknown, { type }: Partial<NumberCell>) => {
  if (value === null || value === undefined) {
    return ""
  }
  if (typeof value === "object") {
    return JSON.stringify(value)
  }
  if (type === "number" && isUnread(value)) {
    return unreadText(value)
  }
  const text = String(value)
  // 1.125 with no more to it is a thousand and something.
  return type === "number" && /^-?[1-9]\d{0,2}\.\d{3}$/.test(text)
    ? `${text}0`
    : text
}
