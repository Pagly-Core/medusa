"use client"

import * as React from "react"

import { inputBaseStyles } from "@/components/input"
import {
  LocaleNumberInput,
  type LocaleNumberInputProps,
} from "@/components/locale-number-input"
import { useNumberHint } from "@/components/locale-number-input/use-number-hint"
import { clx } from "@/utils/clx"

interface NumberInputProps extends Omit<LocaleNumberInputProps, "size"> {
  size?: "base" | "small"
}

/**
 * Pagly: an Input for a quantity, a measure or a rate, in place of the
 * browser's own number field, which each one reads in its own language. It
 * takes a whole number unless `decimalsLimit` says otherwise.
 */
const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  ({ className, size = "base", onProblem, ...props }, ref) => {
    const { field, hint } = useNumberHint(props, onProblem)

    const input = (
      <LocaleNumberInput
        decimalsLimit={0}
        step={1}
        {...props}
        {...field}
        ref={ref}
        className={clx(
          inputBaseStyles,
          "txt-compact-small px-2",
          size === "base" ? "h-8 py-1.5" : "h-7 py-1",
          className
        )}
      />
    )

    return hint ? (
      <>
        {input}
        {hint}
      </>
    ) : (
      input
    )
  }
)
NumberInput.displayName = "NumberInput"

export { NumberInput }
export type { NumberInputProps }
