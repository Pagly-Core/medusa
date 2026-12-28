"use client"

import * as React from "react"
import { useLocale } from "react-aria"

import {
  asUnread,
  isUnread,
  numberProblem,
  readNumber,
  unreadText,
  writeNumber,
  type NumberFieldOptions,
} from "@/utils/read-number"

interface LocaleNumberInputProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "value" | "defaultValue" | "type" | "min" | "max" | "step" | "onChange"
  > {
  /** With "." as its decimal mark, or what `asUnread` made of a text. */
  value?: string | number | null
  defaultValue?: string | number | null
  /**
   * `value` is what `Number()` reads, whatever the language; undefined for
   * nothing. A text that can't be read comes as `asUnread` leaves it, with NaN
   * as its `float`: a form that gets one must not save.
   */
  onValueChange?: (
    value: string | undefined,
    name?: string,
    values?: { value: string; float: number | null; formatted: string }
  ) => void
  /** The most decimals it takes: 0 for a whole number. */
  decimalsLimit?: number
  /** The decimals it always shows once it is left. */
  decimalScale?: number
  min?: number
  max?: number
  /** What the up and down keys add and take away. */
  step?: number
  /** What may be typed beside the number: "$", "UYU", "%". */
  signs?: string[]
  /** Why a number that was read can't be taken: "more than what is left". Its form can't be sent either. */
  problem?: string
  /** What is wrong with the text, told once the field is left; undefined when nothing is. */
  onProblem?: (problem: string | undefined) => void
}

type Draft = {
  text: string
  /** What the form was given for it. */
  given: string
  /** What the form had before, until it takes what it was given. */
  had?: string
}

/** Up to six: past that it is noise of a division, not something to show. */
const decimalsOf = (number: string) =>
  Math.min(number.split(".")[1]?.length ?? 0, 6)

const plain = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value)

const isSame = (one: string, other: string) =>
  one === other ||
  (one !== "" && other !== "" && Number(one) === Number(other)) ||
  // A form that keeps the number of a text that has none.
  (isUnread(one) && other === "NaN")

/**
 * Pagly: a field for a number. What is typed or pasted is read by
 * `readNumber`, the same in every language, and the number is written in the
 * admin's (I18nProvider's) once the field is left. While someone types, the
 * text is theirs: nothing in it moves. A text that can't be read stays, the
 * field says why, and its form can't be sent.
 */
const LocaleNumberInput = React.forwardRef<
  HTMLInputElement,
  LocaleNumberInputProps
>((props, ref) => {
  const {
    value,
    defaultValue,
    onValueChange,
    decimalScale,
    decimalsLimit = decimalScale ?? 2,
    min,
    max,
    step,
    signs,
    problem: refusal,
    onProblem,
    onFocus,
    onBlur,
    onKeyDown,
    onInvalid,
    ...rest
  } = props
  const { locale } = useLocale()
  const inputRef = React.useRef<HTMLInputElement>(null)
  React.useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(
    ref,
    () => inputRef.current
  )

  const options: NumberFieldOptions = {
    decimals: decimalsLimit,
    min,
    max,
    signs,
  }
  const [own, setOwn] = React.useState(() => plain(defaultValue))
  const current = "value" in props ? plain(value) : own

  const [draft, setDraft] = React.useState<Draft | null>(null)
  const [isFocused, setIsFocused] = React.useState(false)
  const [isTold, setIsTold] = React.useState(false)
  const selectsAll = React.useRef(false)

  if (draft?.had !== undefined && isSame(draft.given, current)) {
    setDraft({ ...draft, had: undefined })
  }

  const write = (number: string, group: boolean) =>
    number === "" || Number.isNaN(Number(number))
      ? ""
      : writeNumber(number, locale, {
          // One that came with more decimals than it takes is shown as it is.
          decimals: Math.max(
            decimalsLimit,
            decimalScale === undefined ? decimalsOf(number) : 0
          ),
          scale: group ? decimalScale : 0,
          group,
        })

  const isDraft =
    !!draft && (isSame(draft.given, current) || draft.had === current)
  const text = isDraft
    ? draft.text
    : isUnread(current)
    ? unreadText(current)
    : write(current, !isFocused)

  const isUnreadable = isDraft ? isUnread(draft.given) : isUnread(current)
  const problem = isUnreadable
    ? numberProblem(text, locale, options)
    : refusal || undefined
  const isRefused = isUnreadable || !!problem
  // One that was there when the field opened is told at once.
  const told = problem && (isTold || !isFocused) ? problem : undefined

  React.useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(problem ?? "")
  }, [problem])

  const onProblemRef = React.useRef(onProblem)
  onProblemRef.current = onProblem
  React.useEffect(() => onProblemRef.current?.(told), [told])

  React.useLayoutEffect(() => {
    if (isFocused && selectsAll.current) {
      inputRef.current?.select()
    }
    selectsAll.current = false
  }, [isFocused])

  const give = (next: string) => {
    const reading = readNumber(next, options)
    const given =
      reading.kind === "empty"
        ? ""
        : reading.kind === "number"
        ? reading.value
        : asUnread(next)

    setDraft({ text: next, given, had: current })
    setOwn(given)
    if (reading.kind !== "refused") {
      setIsTold(false)
    }
    onValueChange?.(given || undefined, props.name, {
      value: given,
      float: given === "" ? null : Number(given),
      formatted: next,
    })
  }

  return (
    <input
      inputMode={decimalsLimit === 0 ? "numeric" : "decimal"}
      autoComplete="off"
      {...rest}
      ref={inputRef}
      type="text"
      value={text}
      aria-invalid={told ? true : props["aria-invalid"]}
      data-unread={isRefused || undefined}
      onChange={(event) => give(event.target.value)}
      onFocus={(event) => {
        const { selectionStart, selectionEnd, value: shown } = event.target
        selectsAll.current =
          !!shown && selectionStart === 0 && selectionEnd === shown.length
        if (!props.readOnly) {
          setIsFocused(true)
        }
        onFocus?.(event)
      }}
      onBlur={(event) => {
        setIsFocused(false)
        setIsTold(isRefused)
        if (!isUnreadable) {
          setDraft(null)
        }
        onBlur?.(event)
      }}
      onInvalid={(event) => {
        if (isRefused) {
          // The field says it itself: no second message from the browser.
          event.preventDefault()
          setIsTold(true)
          const input = event.currentTarget
          const first = [...(input.form?.elements ?? [])].find(
            (element) =>
              "validity" in element &&
              !(element as HTMLInputElement).validity.valid
          )
          if (first === input) {
            input.focus()
          }
        }
        onInvalid?.(event)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        const way =
          event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0
        if (!step || !way || props.readOnly || event.defaultPrevented) {
          return
        }
        event.preventDefault()
        const reading = readNumber(text, options)
        if (reading.kind === "refused") {
          return
        }
        const from = reading.kind === "number" ? Number(reading.value) : 0
        const next = Math.min(
          max ?? Infinity,
          Math.max(min ?? -Infinity, from + way * step)
        )
        give(write(String(next), false))
      }}
    />
  )
})
LocaleNumberInput.displayName = "LocaleNumberInput"

export { LocaleNumberInput }
export type { LocaleNumberInputProps }
