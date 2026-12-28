import { useNumberProblem } from "@medusajs/ui"
import { Controller, useWatch } from "react-hook-form"

import { useDataGridCell, useDataGridCellError } from "../hooks"
import { numberOptionsOf } from "../numbers"
import { DataGridCellProps, InternalColumnMeta } from "../types"
import { DataGridCellContainer } from "./data-grid-cell-container"
import { DataGridNumberInput } from "./data-grid-number-input"

export const DataGridNumberCell = <TData, TValue = any>({
  context,
  ...rest
}: DataGridCellProps<TData, TValue> & {
  min?: number
  max?: number
  placeholder?: string
}) => {
  const { field, control, renderProps } = useDataGridCell({
    context,
  })
  const errorProps = useDataGridCellError({ context })

  const { container, input } = renderProps

  // Pagly: the column says how its numbers are read, typed or pasted.
  const meta = context.column?.columnDef.meta as
    | InternalColumnMeta<TData, any>
    | undefined
  const options = numberOptionsOf({ type: "number", number: meta?.number })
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
            <div className="size-full">
              <DataGridNumberInput
                field={field}
                inputProps={input}
                options={options}
                className="txt-compact-small placeholder:text-ui-fg-muted size-full bg-transparent outline-none"
                {...rest}
              />
            </div>
          </DataGridCellContainer>
        )
      }}
    />
  )
}
