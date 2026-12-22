// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  NOTHING_SELECTED,
  allSelected,
  listBulkSelection,
  pickRows,
  rowsOf,
  selectedCount,
  selectionFor,
  useListSelection,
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
    expect(listBulkSelection(none, "product", {}, selectedCount(none, 3))).toBeNull()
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

    expect(listBulkSelection(NOTHING_SELECTED, "product", {}, 0)).toBeNull()
    expect(listBulkSelection(picked, "product", { q: "luz" }, 9)).toEqual({ resource: "product", ids: ["a"] })
    expect(listBulkSelection(but, "product", { q: "luz" }, 9)).toEqual({ resource: "product", filter: { q: "luz" }, except: ["b"] })
    expect(listBulkSelection(allSelected(ALL), "inventory_item", {}, 9)).toEqual({ resource: "inventory_item", filter: {} })
  })
})

describe("a list's selection as the list lives", () => {
  const PUBLISHED = { status: ["published"] }
  const use = (rows: string[], query: object = PUBLISHED) =>
    renderHook(
      (props: { rows: string[]; query: object }) =>
        useListSelection({
          resource: "product",
          query: props.query,
          total: props.rows.length,
          page: props.rows,
        }),
      { initialProps: { rows, query } }
    )
  const untick = (hook: ReturnType<typeof use>, id: string) =>
    act(() => hook.result.current.onRowsChange((rows) => ({ ...rows, [id]: false })))

  it("lets go of every row for good when the filter changes: coming back ticks nothing", () => {
    const hook = use(PAGE_1)
    act(() => hook.result.current.selectAll())
    hook.rerender({ rows: PAGE_2, query: { status: ["draft"] } })
    hook.rerender({ rows: PAGE_1, query: PUBLISHED })

    expect(hook.result.current.count).toBe(0)
    expect(hook.result.current.selection).toBeNull()
  })

  it("forgets a row that was deleted, ticked or not, so the count stays true", () => {
    const hook = use(PAGE_1)
    act(() => hook.result.current.selectAll())
    untick(hook, "a")
    act(() => hook.result.current.forget("a"))
    hook.rerender({ rows: ["b", "c"], query: PUBLISHED })

    expect(hook.result.current.count).toBe(2)
    expect(hook.result.current.selection).toEqual({ resource: "product", filter: PUBLISHED })

    const picked = use(PAGE_1)
    act(() => picked.result.current.onRowsChange({ a: true, b: true }))
    act(() => picked.result.current.forget("a"))
    expect(picked.result.current.selection).toEqual({ resource: "product", ids: ["b"] })
  })

  it("never says less than the page shows ticked", () => {
    const hook = use(["a", "b"])
    act(() => hook.result.current.selectAll())
    untick(hook, "a")
    // "a" left the list some other way: another person deleted it.
    hook.rerender({ rows: ["b"], query: PUBLISHED })

    expect(hook.result.current.rows).toEqual({ b: true })
    expect(hook.result.current.count).toBe(1)
    expect(hook.result.current.selection).not.toBeNull()
  })

  it("ends once every row was unticked: a new one is not ticked by itself", () => {
    const hook = use(["a", "b"])
    act(() => hook.result.current.selectAll())
    untick(hook, "a")
    untick(hook, "b")
    hook.rerender({ rows: ["a", "b", "new"], query: PUBLISHED })

    expect(hook.result.current.selection).toBeNull()
    expect(hook.result.current.rows).toEqual({})
  })
})
