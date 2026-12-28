// @vitest-environment jsdom
import {
  ColumnDef,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table"
import { act, renderHook } from "@testing-library/react"
import { useForm } from "react-hook-form"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("../../components", () => ({}))

import { useCommandHistory } from "../../../../hooks/use-command-history"
import { createDataGridHelper } from "../../helpers/create-data-grid-column-helper"
import { createDataGridPriceColumns } from "../../helpers/create-data-grid-price-columns"
import { DataGridMatrix } from "../../models"
import { DataGridCoordinates } from "../../types"
import { useDataGridClipboardEvents } from "../use-data-grid-clipboard-events"
import { useDataGridFormHandlers } from "../use-data-grid-form-handlers"

type Row = { id: string }

const prices = createDataGridPriceColumns<Row, any>({
  currencies: ["uyu", "kwd", "clp"],
  getFieldName: (context, value) => `rows.${context.row.index}.${value}`,
  t: ((key: string) => key) as any,
})

const stock = [
  createDataGridHelper<Row, any>().column({
    id: "stock",
    header: () => null,
    cell: () => null,
    field: (context) => `rows.${context.row.index}.stock`,
    type: "togglable-number",
  }),
]

/** A grid of two rows, with what its clipboard and its form do. */
const grid = (
  columns: ColumnDef<Row>[],
  rows: Record<string, unknown>[],
  from: DataGridCoordinates,
  to = from
) => {
  const container = { current: document.body }
  const { result } = renderHook(() => {
    const form = useForm<any>({ defaultValues: { rows } })
    const table = useReactTable<Row>({
      data: rows.map((_, index) => ({ id: `${index}` })),
      columns,
      getCoreRowModel: getCoreRowModel(),
    })
    const matrix = new DataGridMatrix<Row, any>(
      table.getRowModel().flatRows,
      columns,
      true
    )
    const history = useCommandHistory()
    const values = useDataGridFormHandlers({ matrix, form, anchor: from })
    const clipboard = useDataGridClipboardEvents({
      containerRef: container,
      matrix,
      isEditing: false,
      anchor: from,
      rangeEnd: to,
      ...values,
      execute: history.execute,
    } as any)

    return { form, history, clipboard }
  })
  const event = (text = "") => {
    const written = { text }
    return {
      written,
      preventDefault: vi.fn(),
      clipboardData: {
        getData: () => text,
        setData: (_type: string, given: string) => (written.text = given),
      },
    }
  }

  return {
    paste: (text: string) =>
      act(() => result.current.clipboard.handlePasteEvent(event(text) as any)),
    copy: () => {
      const given = event()
      result.current.clipboard.handleCopyEvent(given as any)
      return given.written.text
    },
    undo: () => act(() => result.current.history.undo()),
    redo: () => act(() => result.current.history.redo()),
    rows: () => result.current.form.getValues("rows"),
  }
}

const UYU = { row: 0, col: 0 }
const KWD = { row: 0, col: 1 }
const CLP = { row: 0, col: 2 }
const isNumber = (value: unknown) =>
  value !== "" && value != null && !Number.isNaN(Number(value))

describe("prices pasted in a grid", () => {
  it.each([
    ["1.000", 1000],
    ["1,000", 1000],
    ["1.386,50", 1386.5],
    ["1,386.50", 1386.5],
    ["$ 1.000", 1000],
    ["12.34", 12.34],
    ["1.000\r\n", 1000],
  ])("%j is %d", (text, amount) => {
    const { paste, rows } = grid(prices, [{ uyu: 5 }], UYU)
    paste(text)

    expect(Number(rows()[0].uyu)).toBe(amount)
  })

  it("keeps what it can't read, and never as a price", () => {
    const { paste, rows } = grid(prices, [{ uyu: 5 }], UYU)
    paste("0.125")

    expect(isNumber(rows()[0].uyu)).toBe(false)
    expect(String(rows()[0].uyu)).toContain("0.125")
  })

  it("takes no price below zero", () => {
    const { paste, rows } = grid(prices, [{ uyu: 5 }], UYU)
    paste("-5")

    expect(isNumber(rows()[0].uyu)).toBe(false)
  })

  it("reads each cell with its own currency", () => {
    const { paste, rows } = grid(prices, [{}], UYU, CLP)
    paste("1.250\t0.125\t1.250")

    expect(rows()[0]).toMatchObject({ uyu: 1250, kwd: 0.125, clp: 1250 })
  })

  it("takes a column of a spreadsheet, one price a row", () => {
    const { paste, rows } = grid(prices, [{}, {}], UYU, { row: 1, col: 0 })
    paste("1.000\r\n2.000,50\r\n")

    expect(rows()).toMatchObject([{ uyu: 1000 }, { uyu: 2000.5 }])
  })

  it("goes back and forth without reading an amount again", () => {
    // 1.125 dinars, as a cell stores what was typed in it.
    const { paste, undo, redo, rows } = grid(prices, [{ kwd: "1.125" }], KWD)
    paste("2,5000")
    undo()
    expect(Number(rows()[0].kwd)).toBe(1.125)
    redo()
    expect(Number(rows()[0].kwd)).toBe(2.5)
  })

  it("copies an amount that is read back the same", () => {
    const from = grid(prices, [{ kwd: 1.125 }], KWD)
    const to = grid(prices, [{}], KWD)
    to.paste(from.copy())

    expect(Number(to.rows()[0].kwd)).toBe(1.125)
  })
})

describe("stock pasted in a grid", () => {
  const cell = { quantity: 5, checked: true, disabledToggle: false }

  it("takes a number from outside", () => {
    const { paste, rows } = grid(stock, [{ stock: cell }], UYU)
    paste("2,5")

    expect(rows()[0].stock).toEqual({ ...cell, quantity: 2.5 })
  })

  it("doesn't choose between 1000 and 1", () => {
    const { paste, rows } = grid(stock, [{ stock: cell }], UYU)
    paste("1.000")

    expect(isNumber(rows()[0].stock.quantity)).toBe(false)
  })

  it("takes a cell copied in the grid", () => {
    const from = grid(stock, [{ stock: { ...cell, quantity: 1.125 } }], UYU)
    const to = grid(stock, [{ stock: cell }], UYU)
    to.paste(from.copy())

    expect(to.rows()[0].stock).toEqual({ ...cell, quantity: 1.125 })
  })
})
