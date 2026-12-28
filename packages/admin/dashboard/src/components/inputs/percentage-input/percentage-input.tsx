import { clx, LocaleNumberInput, Text, useNumberHint } from "@medusajs/ui"
import { ComponentProps, ElementRef, forwardRef } from "react"

const SIGNS = ["%"]

/** Pagly: a percentage has up to four decimals, as a tax rate does. */
const DECIMALS = 4

export const PercentageInput = forwardRef<
  ElementRef<"input">,
  ComponentProps<typeof LocaleNumberInput>
>(({ min = 0, max = 100, className, onProblem, ...props }, ref) => {
  const { field, hint } = useNumberHint(props, onProblem)

  const box = (
    <div className="relative">
      <LocaleNumberInput
        ref={ref}
        min={min}
        max={max}
        decimalsLimit={DECIMALS}
        decimalScale={2}
        signs={SIGNS}
        {...props}
        {...field}
        className={clx(
          "caret-ui-fg-base bg-ui-bg-field shadow-buttons-neutral transition-fg txt-compact-small flex w-full select-none appearance-none items-center justify-between rounded-md px-2 py-1.5 pl-10 text-left outline-none",
          "placeholder:text-ui-fg-muted text-ui-fg-base",
          "hover:bg-ui-bg-field-hover",
          "focus-visible:shadow-borders-interactive-with-active data-[state=open]:!shadow-borders-interactive-with-active",
          "aria-[invalid=true]:border-ui-border-error aria-[invalid=true]:shadow-borders-error",
          "invalid:border-ui-border-error invalid:shadow-borders-error",
          "disabled:!bg-ui-bg-disabled disabled:!text-ui-fg-disabled",
          className
        )}
      />
      <div className="absolute inset-y-0 left-0 z-10 flex w-8 items-center justify-center border-r">
        <Text
          className="text-ui-fg-muted"
          size="small"
          leading="compact"
          weight="plus"
        >
          %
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
PercentageInput.displayName = "PercentageInput"
