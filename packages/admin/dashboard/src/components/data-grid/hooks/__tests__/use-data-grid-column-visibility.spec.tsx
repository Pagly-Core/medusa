// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useDataGridColumnVisibility } from "../use-data-grid-column-visibility"

const leaf = (id: string, visible: boolean, hiddenByDefault = false) => ({
  id,
  columnDef: { id, enableHiding: true, meta: { name: id, hiddenByDefault } },
  getIsVisible: () => visible,
  getCanHide: () => true,
  toggleVisibility: vi.fn(),
})

const setup = (columns: ReturnType<typeof leaf>[]) => {
  const setColumnVisibility = vi.fn()
  const grid = {
    getAllLeafColumns: () => columns,
    setColumnVisibility,
  } as any
  const { result } = renderHook(() =>
    useDataGridColumnVisibility(grid, { toggleColumn: vi.fn() } as any)
  )
  return { result: result.current, setColumnVisibility }
}

describe("the View menu with a column that starts hidden", () => {
  it("counts the start-hidden column as the default, not as a change", () => {
    const { result } = setup([
      leaf("currency_prices.uyu", true),
      leaf("region_prices.reg_uy", false, true),
    ])

    expect(result.columnOptions.map((c) => c.defaultChecked)).toEqual([
      true,
      false,
    ])
    expect(result.hasChanged).toBe(false)
  })

  it("sees a shown start-hidden column as a change", () => {
    const { result } = setup([
      leaf("currency_prices.uyu", true),
      leaf("region_prices.reg_uy", true, true),
    ])

    expect(result.hasChanged).toBe(true)
  })

  it("resets to the start-hidden defaults, not to every column shown", () => {
    const { result, setColumnVisibility } = setup([
      leaf("currency_prices.uyu", false),
      leaf("region_prices.reg_uy", true, true),
    ])

    result.handleResetColumns()

    expect(setColumnVisibility).toHaveBeenCalledWith({
      "region_prices.reg_uy": false,
    })
  })
})
