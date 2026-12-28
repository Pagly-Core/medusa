// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import { useNumberProblem, type NumberFieldOptions } from "@medusajs/ui"
import { useMemo } from "react"
import { Controller, ControllerRenderProps, useWatch } from "react-hook-form"

import { CurrencyInfo, currencies } from "../../../lib/data/currencies"
import { useDataGridCell, useDataGridCellError } from "../hooks"
import { DataGridCellProps, InputProps } from "../types"
import { amountIn } from "../numbers"
import { DataGridCellContainer } from "./data-grid-cell-container"
import { DataGridNumberInput } from "./data-grid-number-input"

export interface DataGridCurrencyCellProps<TData, TValue = any>
  extends DataGridCellProps<TData, TValue> {
  code: string
}

export const DataGridCurrencyCell = <TData, TValue = any>({
  context,
  code,
}: DataGridCurrencyCellProps<TData, TValue>) => {
  const { field, control, renderProps } = useDataGridCell({
    context,
  })
  const errorProps = useDataGridCellError({ context })

  const { container, input } = renderProps

  const currency = currencies[code.toUpperCase()]
  const options = useMemo(() => amountIn(code), [code])
  const problem = useNumberProblem(useWatch({ control, name: field }), options)

  return (
    <Controller
      control={control}
      name={field}
      render={({ field }) => {
        return (
          <DataGridCellContainer
            {...container}
            {...errorProps}
            problem={problem}
          >
            <Inner
              field={field}
              inputProps={input}
              currencyInfo={currency}
              options={options}
            />
          </DataGridCellContainer>
        )
      }}
    />
  )
}

const Inner = ({
  field,
  inputProps,
  currencyInfo,
  options,
}: {
  field: ControllerRenderProps<any, string>
  inputProps: InputProps
  currencyInfo: CurrencyInfo
  options: NumberFieldOptions
}) => {
  return (
    <div className="relative flex size-full items-center">
      <span
        className="txt-compact-small text-ui-fg-muted pointer-events-none absolute left-0 w-fit min-w-4"
        aria-hidden
      >
        {currencyInfo.symbol_native}
      </span>
      <DataGridNumberInput
        field={field}
        inputProps={inputProps}
        options={options}
        decimalScale={currencyInfo.decimal_digits}
        className="txt-compact-small w-full flex-1 cursor-default appearance-none bg-transparent pl-8 text-right outline-none"
      />
    </div>
  )
}
