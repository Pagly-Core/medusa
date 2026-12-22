import { describe, expect, it } from "vitest"

import {
  NOTHING_SELECTED,
  allSelected,
  listBulkSelection,
  pickRows,
  rowsOf,
  selectedCount,
  selectionFor,
} from "../list-selection"

/** Pagly: what is ticked in Productos and Inventario, across pages. */
const PAGE_1 = ["a", "b", "c"]
const PAGE_2 = ["d", "e"]
const ALL = '{"q":"luz"}'

describe("a list's selection", () => {
  it("keeps the rows ticked on another page", () => {
    const first = pickRows(NOTHING_SELECTED, { a: true, b: true }, PAGE_1)
    const second = pickRows(first, { ...rowsOf(first, PAGE_2), d: true }, PAGE_2)

    expect(second).toEqual({ mode: "ids", ids: ["a", "b", "d"] })
    expect(selectedCount(second, 5)).toBe(3)
    expect(rowsOf(second, PAGE_2)).toEqual({ a: true, b: true, d: true })
  })

  it("unticks a row", () => {
    const both = pickRows(NOTHING_SELECTED, { a: true, b: true }, PAGE_1)

    expect(pickRows(both, { b: true }, PAGE_1)).toEqual({ mode: "ids", ids: ["b"] })
  })

  it("takes every row of the filter, on every page, but the ones unticked", () => {
    const all = allSelected(ALL)
    expect(selectedCount(all, 248)).toBe(248)
    expect(rowsOf(all, PAGE_2)).toEqual({ d: true, e: true })

    const but = pickRows(all, { a: true, c: true }, PAGE_1)
    expect(selectedCount(but, 248)).toBe(247)
    expect(rowsOf(but, PAGE_1)).toEqual({ a: true, c: true })
    // The other pages stay ticked, and the row can be ticked again.
    expect(rowsOf(but, PAGE_2)).toEqual({ d: true, e: true })
    expect(selectedCount(pickRows(but, { a: true, b: true, c: true }, PAGE_1), 248)).toBe(248)
  })

  it("is nothing once every row of the filter was unticked", () => {
    const none = pickRows(allSelected(ALL), {}, PAGE_1)

    expect(selectedCount(none, 3)).toBe(0)
    expect(listBulkSelection(none, "product", {}, 3)).toBeNull()
  })

  it("lets go of every row when the filter changes, but keeps the rows ticked one by one", () => {
    const picked = pickRows(NOTHING_SELECTED, { a: true }, PAGE_1)

    expect(selectionFor(allSelected(ALL), ALL)).toEqual(allSelected(ALL))
    expect(selectionFor(allSelected(ALL), "{}")).toEqual(NOTHING_SELECTED)
    expect(selectionFor(picked, "{}")).toEqual(picked)
  })

  it("reads as the server takes it: the ids, or the filter and what was unticked", () => {
    const picked = pickRows(NOTHING_SELECTED, { a: true }, PAGE_1)
    const but = pickRows(allSelected(ALL), { a: true, c: true }, PAGE_1)

    expect(listBulkSelection(NOTHING_SELECTED, "product", {}, 9)).toBeNull()
    expect(listBulkSelection(picked, "product", { q: "luz" }, 9)).toEqual({ resource: "product", ids: ["a"] })
    expect(listBulkSelection(but, "product", { q: "luz" }, 9)).toEqual({ resource: "product", filter: { q: "luz" }, except: ["b"] })
    expect(listBulkSelection(allSelected(ALL), "inventory_item", {}, 9)).toEqual({ resource: "inventory_item", filter: {} })
  })
})
