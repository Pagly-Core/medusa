import { LocaleNumberInput, type NumberFieldOptions } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { ControllerRenderProps } from "react-hook-form"

import { useCombinedRefs } from "../../../hooks/use-combined-refs"
import { InputProps } from "../types"

type DataGridNumberInputProps = {
  field: ControllerRenderProps<any, string>
  inputProps: InputProps
  options: NumberFieldOptions
  /** The decimals it always shows. */
  decimalScale?: number
  min?: number
  max?: number
  placeholder?: string
  className?: string
}

/** Pagly: the field of a grid's number cell. The form gets the number when it is left. */
export const DataGridNumberInput = ({
  field,
  inputProps,
  options,
  ...props
}: DataGridNumberInputProps) => {
  const { value, onChange: _, onBlur, ref, ...rest } = field
  const {
    ref: inputRef,
    onBlur: onInputBlur,
    onFocus,
    onChange,
    ...attributes
  } = inputProps

  const [localValue, setLocalValue] = useState<string | number>(value ?? "")

  useEffect(() => {
    setLocalValue(value ?? "")
  }, [value])

  const combinedRefs = useCombinedRefs(inputRef, ref)

  return (
    <LocaleNumberInput
      {...rest}
      {...attributes}
      {...props}
      ref={combinedRefs}
      value={localValue}
      onValueChange={(next) => setLocalValue(next ?? "")}
      onBlur={() => {
        onBlur()
        onInputBlur()

        if (String(localValue) !== String(value ?? "")) {
          onChange(localValue, value)
        }
      }}
      onFocus={onFocus}
      decimalsLimit={options.decimals}
      signs={options.signs}
      min={props.min ?? options.min}
      max={props.max ?? options.max}
      tabIndex={-1}
    />
  )
}
