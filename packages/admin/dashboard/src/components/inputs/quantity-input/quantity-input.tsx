// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import {
  LocaleNumberInput,
  NumberInput,
  Text,
  clx,
  useNumberHint,
} from "@medusajs/ui"
import { ComponentPropsWithoutRef, forwardRef } from "react"

import { QUANTITY } from "../../data-grid/numbers"

type QuantityInputProps = ComponentPropsWithoutRef<typeof NumberInput> & {
  /**
   * The unit the quantity is counted in, e.g. `lb`. When omitted the input is
   * rendered unchanged.
   */
  unitOfMeasure?: string | null
}

/**
 * A number input that renders an inventory item's unit of measure as a suffix,
 * so a fractional quantity reads as `0.25 | lb`.
 */
export const QuantityInput = forwardRef<
  HTMLInputElement,
  QuantityInputProps
>(({ unitOfMeasure, className, size = "base", onProblem, ...props }, ref) => {
  const { problem, field, hint } = useNumberHint(props, onProblem)

  if (!unitOfMeasure) {
    return (
      <NumberInput
        ref={ref}
        size={size}
        className={className}
        decimalsLimit={QUANTITY.decimals}
        onProblem={onProblem}
        {...props}
      />
    )
  }

  const isInvalid =
    !!problem ||
    props["aria-invalid"] === true || props["aria-invalid"] === "true"

  const box = (
    <div
      className={clx(
        "bg-ui-bg-field shadow-borders-base transition-fg flex w-full items-center overflow-hidden rounded-md",
        "hover:bg-ui-bg-field-hover",
        "focus-within:shadow-borders-interactive-with-active",
        size === "small" ? "h-7" : "h-8",
        isInvalid && "!shadow-borders-error",
        className
      )}
    >
      <LocaleNumberInput
        ref={ref}
        decimalsLimit={QUANTITY.decimals}
        step={1}
        signs={[unitOfMeasure]}
        className={clx(
          "txt-compact-small text-ui-fg-base placeholder-ui-fg-muted",
          "size-full min-w-0 flex-1 appearance-none bg-transparent px-2 outline-none",
          "disabled:text-ui-fg-disabled disabled:cursor-not-allowed",
          size === "small" ? "py-1" : "py-1.5"
        )}
        {...props}
        {...field}
      />
      <div className="flex h-full max-w-16 shrink-0 items-center border-l px-2">
        <Text
          className="text-ui-fg-muted truncate"
          size="small"
          leading="compact"
          weight="plus"
        >
          {unitOfMeasure}
        </Text>
      </div>
    </div>
  )

  return hint ? (
    <>
      {box}
      {hint}
    </>
  ) : (
    box
  )
})
QuantityInput.displayName = "QuantityInput"
