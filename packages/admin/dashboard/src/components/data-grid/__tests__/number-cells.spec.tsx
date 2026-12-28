// @vitest-environment jsdom
import { I18nProvider } from "@medusajs/ui"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { ReactNode } from "react"
import { useForm } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

const grid = vi.hoisted(() => ({ cell: {} as any }))

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("../hooks", () => ({
  useDataGridCell: () => grid.cell,
  useDataGridCellError: () => ({}),
}))
vi.mock("../components/data-grid-cell-container", () => ({
  DataGridCellContainer: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}))

import { TieredPriceCell } from "../../table/table-cells/common/tiered-price-cell/tiered-price-cell"
import { DataGridCurrencyCell } from "../components/data-grid-currency-cell"
import { DataGridNumberCell } from "../components/data-grid-number-cell"
import { DataGridTogglableNumberCell } from "../components/data-grid-toggleable-number-cell"

/** A cell on its own, as its grid draws it, in a browser that reads numbers the American way. */
const show = (
  Cell: (props: any) => JSX.Element,
  value: unknown,
  locale = "es"
) => {
  const onChange = vi.fn()
  const Grid = () => {
    const { control } = useForm({ defaultValues: { cell: value } })
    grid.cell = {
      field: "cell",
      control,
      renderProps: {
        container: {},
        input: { onChange, onBlur: vi.fn(), onFocus: vi.fn(), ref: vi.fn() },
      },
    }
    return (
      <Cell
        context={{}}
        code="uyu"
        onOpenModal={vi.fn()}
        getTieredFieldName={() => "tiers"}
      />
    )
  }
  render(
    <I18nProvider locale={locale}>
      <Grid />
    </I18nProvider>
  )
  const input = document.querySelector("input") as HTMLInputElement

  return {
    input,
    type: (text: string) => {
      fireEvent.change(input, { target: { value: text } })
      fireEvent.blur(input)
      return onChange.mock.lastCall?.[0]
    },
  }
}

afterEach(cleanup)

// The grid saves what a cell hands it with Number().
describe.each([
  ["a price", DataGridCurrencyCell],
  ["a price with tiers", TieredPriceCell],
])("%s in a grid", (_, Cell) => {
  it.each([
    ["1.000", 1000],
    ["1,000", 1000],
    ["1.386,50", 1386.5],
    ["1000.5", 1000.5],
    ["12.34", 12.34],
  ])("%s is %d, whatever the admin's language", (text, amount) => {
    expect(Number(show(Cell, 0).type(text))).toBe(amount)
    cleanup()
    expect(Number(show(Cell, 0, "en").type(text))).toBe(amount)
  })

  it("is kept as it was typed, and not as a price, when it can't be read", () => {
    const { input, type } = show(Cell, 5)

    expect(type("0.125")).toBeTruthy()
    expect(Number(type("0.125"))).toBeNaN()
    expect(input.value).toBe("0.125")
  })

  it("is written in the admin's language", () => {
    expect(show(Cell, 1386.5).input.value).toBe("1.386,50")
    cleanup()
    expect(show(Cell, 1386.5, "en").input.value).toBe("1,386.50")
  })
})

it("a quantity in a grid can have decimals, so 1.000 is asked about", () => {
  const { type } = show(DataGridTogglableNumberCell, {
    quantity: 1,
    checked: true,
    disabledToggle: false,
  })

  expect(Number(type("2,5").quantity)).toBe(2.5)
  expect(Number(type("0.125").quantity)).toBe(0.125)
  expect(Number(type("1000").quantity)).toBe(1000)
  expect(Number(type("1.000").quantity)).toBeNaN()
})

it("stock in a grid doesn't go below zero", () => {
  const { type } = show(DataGridTogglableNumberCell, {
    quantity: 1,
    checked: true,
    disabledToggle: false,
  })

  expect(Number(type("-5").quantity)).toBeNaN()
})

it("a whole quantity in a grid has none", () => {
  const { type } = show(DataGridNumberCell, 1)

  expect(Number(type("1.000"))).toBe(1000)
})
