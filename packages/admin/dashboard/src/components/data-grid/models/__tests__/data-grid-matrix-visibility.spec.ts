import { describe, expect, it } from "vitest"

import { DataGridMatrix } from "../data-grid-matrix"
import { disableHiddenColumns } from "../../utils"

const priceColumn = (id: string) =>
  ({
    id,
    meta: { name: id, field: () => `prices.${id}`, type: "number" },
  }) as any

const columns = [
  priceColumn("currency_prices.uyu"),
  priceColumn("region_prices.reg_uy"),
  priceColumn("currency_prices.usd"),
]
const rows = [{ id: "0", original: {} }] as any

describe("a hidden column in the grid's keyboard map", () => {
  it("is skipped when moving right, so a hidden region price is never reached", () => {
    const matrix = new DataGridMatrix(rows, columns)
    disableHiddenColumns(matrix, columns, { "region_prices.reg_uy": false })

    expect(matrix.getValidMovement(0, 0, "ArrowRight")).toEqual({
      row: 0,
      col: 2,
    })
  })

  it("is reachable again once the View menu shows it", () => {
    const matrix = new DataGridMatrix(rows, columns)
    disableHiddenColumns(matrix, columns, {})

    expect(matrix.getValidMovement(0, 0, "ArrowRight")).toEqual({
      row: 0,
      col: 1,
    })
  })
})
