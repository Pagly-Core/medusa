import { Minus, Plus } from "@medusajs/icons"
import {
  clx,
  LocaleNumberInput,
  numberForForm,
  useNumberHint,
} from "@medusajs/ui"
import { forwardRef, InputHTMLAttributes } from "react"
import { useTranslation } from "react-i18next"

type InputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange" | "size"
>

interface NumberInputProps extends InputProps {
  /** Null once it is emptied; a text that can't be read is no number either. */
  value: number | null
  onChange: (value: number | null) => void
  size?: "base" | "small"
  min?: number
  max?: number
  step?: number
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      value,
      onChange,
      size = "base",
      min = 0,
      max = 100,
      step = 1,
      className,
      disabled,
      ...props
    },
    ref
  ) => {
    // Pagly: copy comes from the plugin's catalogs in src/admin/i18n.
    const { t } = useTranslation()

    // Pagly: read the same as every other number, and told when it can't be.
    const { problem, field, hint } = useNumberHint(props)
    const count = Number(value ?? min)
    const isCount = !Number.isNaN(count)

    const box = (
      <div
        className={clx(
          "inline-flex rounded-md bg-ui-bg-field shadow-borders-base overflow-hidden divide-x transition-fg",
          "[&:has(input:focus)]:shadow-borders-interactive-with-active",
          {
            "h-7": size === "small",
            "h-8": size === "base",
            "!shadow-borders-error": !!problem,
          },
          className
        )}
      >
        <LocaleNumberInput
          ref={ref}
          value={value}
          onValueChange={(next) => onChange(numberForForm(next))}
          decimalsLimit={0}
          min={min}
          max={max}
          step={step}
          className="txt-compact-small text-ui-fg-base placeholder:text-ui-fg-muted min-w-0 flex-1 bg-transparent px-2 py-1 outline-none"
          disabled={disabled}
          {...props}
          {...field}
        />
        <button
          className={clx(
            "flex items-center justify-center outline-none transition-fg",
            "disabled:cursor-not-allowed disabled:text-ui-fg-muted",
            "focus:bg-ui-bg-field-component-hover",
            "hover:bg-ui-bg-field-component-hover",
            {
              "size-7": size === "small",
              "size-8": size === "base",
            }
          )}
          type="button"
          onClick={() => onChange(count - step)}
          disabled={!isCount || count - step < min || disabled}
        >
          <Minus />
          <span className="sr-only">
            {t("draftOrders.inputs.decreaseBy", { step })}
          </span>
        </button>
        <button
          className={clx(
            "flex items-center justify-center outline-none transition-fg",
            "disabled:cursor-not-allowed disabled:text-ui-fg-muted",
            "focus:bg-ui-bg-field-hover",
            "hover:bg-ui-bg-field-hover",
            {
              "size-7": size === "small",
              "size-8": size === "base",
            }
          )}
          type="button"
          onClick={() => onChange(count + step)}
          disabled={!isCount || count + step > max || disabled}
        >
          <Plus />
          <span className="sr-only">
            {t("draftOrders.inputs.increaseBy", { step })}
          </span>
        </button>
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
  }
)
