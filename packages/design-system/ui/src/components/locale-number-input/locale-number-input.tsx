"use client"

import * as React from "react"
import { useLocale } from "react-aria"
import Primitive from "react-currency-input-field"

type LocaleNumberInputProps = React.ComponentPropsWithoutRef<typeof Primitive>

/** How a language writes numbers: always grouped, or plain Spanish writes 1000 where it groups 10.000. */
const writtenIn = (locale: string) =>
  ({
    locale,
    useGrouping: "always",
    numberingSystem: "latn",
  } as unknown as { locale: string })

const decimalMarkOf = (intlConfig: LocaleNumberInputProps["intlConfig"]) => {
  const { locale, ...options } = intlConfig ?? {}

  return (
    new Intl.NumberFormat(locale, options as Intl.NumberFormatOptions)
      .formatToParts(1.5)
      .find(({ type }) => type === "decimal")?.value ?? "."
  )
}

/**
 * Pagly: a field for a number, written and read in the language the admin is
 * in (I18nProvider's), whatever the browser's own. Outside the field a number
 * as text always takes "." as its decimal mark and no other separator, so
 * `Number(value)` reads it in every language.
 */
const LocaleNumberInput = React.forwardRef<
  HTMLInputElement,
  LocaleNumberInputProps
>(({ value, defaultValue, onValueChange, ...props }, ref) => {
  const { locale } = useLocale()
  const intlConfig = React.useMemo(
    () => props.intlConfig ?? writtenIn(locale),
    [props.intlConfig, locale]
  )
  const mark = React.useMemo(
    () => props.decimalSeparator ?? decimalMarkOf(intlConfig),
    [props.decimalSeparator, intlConfig]
  )

  const shown = <T,>(given: T) =>
    typeof given === "string" ? given.replace(".", mark) : given
  const plain = (typed: string) => typed.replace(mark, ".")

  return (
    <Primitive
      {...props}
      ref={ref}
      intlConfig={intlConfig}
      value={shown(value)}
      defaultValue={shown(defaultValue)}
      onValueChange={
        onValueChange &&
        ((typed, name, values) =>
          onValueChange(
            typed && plain(typed),
            name,
            values && { ...values, value: plain(values.value) }
          ))
      }
    />
  )
})
LocaleNumberInput.displayName = "LocaleNumberInput"

export { LocaleNumberInput }
export type { LocaleNumberInputProps }
