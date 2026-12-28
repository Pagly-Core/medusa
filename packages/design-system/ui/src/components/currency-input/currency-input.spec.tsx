import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as React from "react"

import { I18nProvider } from "@/components/i18n-provider"
import { CurrencyInput } from "./currency-input"

// The same text is the same amount in every language: a store pastes its
// supplier's prices, and an English admin has people who write in Spanish.

type Amount = { value: string; float: number | null }

const Field = ({
  initial = "",
  onAmount,
  ...props
}: {
  initial?: string
  code: string
  min?: number
  max?: number
  decimalScale?: number
  onAmount: (amount: Amount & { first?: string }) => void
}) => {
  const [value, setValue] = React.useState(initial)

  return (
    <CurrencyInput
      {...props}
      aria-label="amount"
      symbol="$"
      value={value}
      onValueChange={(first, _name, values) => {
        setValue(values?.value ?? "")
        onAmount({
          first,
          value: values?.value ?? "",
          float: values?.float ?? null,
        })
      }}
    />
  )
}

const open = (
  locale: string,
  { initial, code = "uyu", ...props }: Partial<Parameters<typeof Field>[0]> = {}
) => {
  const onAmount = vi.fn()
  render(
    <I18nProvider locale={locale}>
      <Field initial={initial} code={code} {...props} onAmount={onAmount} />
    </I18nProvider>
  )
  const input = screen.getByLabelText<HTMLInputElement>("amount")

  return {
    input,
    onAmount,
    type: (text: string) => {
      fireEvent.focus(input)
      fireEvent.change(input, { target: { value: text } })
      return onAmount.mock.lastCall?.[0]
    },
    leave: () => fireEvent.blur(input),
  }
}

afterEach(cleanup)

describe.each(["en", "es", "pt-BR"])("an amount typed in %s", (locale) => {
  it.each([
    ["1.000", 1000],
    ["1,000", 1000],
    ["1.000.000", 1000000],
    ["1,000,000", 1000000],
    ["1.000,50", 1000.5],
    ["1,000.50", 1000.5],
    ["1000.5", 1000.5],
    ["1000,50", 1000.5],
    ["1386,5", 1386.5],
    ["12.34", 12.34],
    ["10.5", 10.5],
    ["0,5", 0.5],
    [",5", 0.5],
    ["5,", 5],
    ["1 000,50", 1000.5],
    ["1\u00a0000", 1000],
    [" 250 ", 250],
    ["$ 1.000", 1000],
    ["UYU 1.000,50", 1000.5],
    ["1000 $", 1000],
    ["-5", -5],
    ["\u22125,5", -5.5],
    ["-$ 1.000", -1000],
    ["0", 0],
    ["0,00", 0],
  ])("%s is %d", (text, amount) => {
    const { input, type } = open(locale)
    const given = type(text)

    expect(given.float).toBe(amount)
    expect(Number(given.value)).toBe(amount)
    expect(given.first).toBe(given.value)
    // Nobody's digits move while they are typing.
    expect(input.value).toBe(text)
  })

  it.each([
    "0.125",
    "1.00.000",
    "1.000,505",
    "12.34.56",
    "10 x 3",
    "1e5",
    "€ 5",
  ])("%s is not saved as another amount", (text) => {
    const { input, type, leave } = open(locale)
    const given = type(text)
    leave()

    expect(given.float).toBeNaN()
    expect(Number(given.value)).toBeNaN()
    expect(input.value).toBe(text)
    expect(input.validity.valid).toBe(false)
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(screen.getByRole("alert").textContent).toBeTruthy()
  })
})

describe("an amount in a currency without cents", () => {
  it("takes 1.000 as a thousand and refuses 1,5", () => {
    const { type, leave } = open("es", { code: "clp" })

    expect(type("1.000").float).toBe(1000)
    expect(type("1000,00").float).toBe(1000)
    expect(type("1,5").float).toBeNaN()
    leave()
    expect(screen.getByRole("alert").textContent).toBe(
      "Escribí un número sin decimales."
    )
  })
})

describe("an amount in a currency with three decimals", () => {
  it("asks which one 1.250 is", () => {
    const { type, leave, input } = open("es", { code: "kwd" })

    expect(type("1.250").float).toBeNaN()
    leave()
    expect(screen.getByRole("alert").textContent).toBe(
      "¿Es 1250 o 1,25? Escribilo de una de esas dos formas."
    )
    expect(input.value).toBe("1.250")

    // Either of the two it offers is taken, and the message goes.
    expect(type("1,25").float).toBe(1.25)
    expect(type("1250").float).toBe(1250)
    leave()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("knows the ones that can only be one thing", () => {
    const { type } = open("es", { code: "kwd" })

    expect(type("0.125").float).toBe(0.125)
    expect(type("1000,125").float).toBe(1000.125)
    expect(type("1.000,125").float).toBe(1000.125)
  })

  it("says so in the admin's language", () => {
    const { type, leave } = open("en", { code: "kwd" })
    type("1.250")
    leave()

    expect(screen.getByRole("alert").textContent).toBe(
      "Is it 1250 or 1.25? Type it one of those two ways."
    )
  })
})

describe("an amount out of the field's range", () => {
  it("is not given as a number", () => {
    const { type, leave } = open("es", { min: 0 })

    expect(type("-5").float).toBeNaN()
    leave()
    expect(screen.getByRole("alert").textContent).toBe(
      "No puede ser menos de 0."
    )
  })
})

describe("what the field shows", () => {
  it("is written the way the admin's language does", () => {
    const given = { initial: "1386.5", decimalScale: 2 }
    expect(open("es", given).input.value).toBe("1.386,50")
    cleanup()
    expect(open("en", given).input.value).toBe("1,386.50")
  })

  it("is settled once the field is left", () => {
    const { input, type, leave } = open("es", { decimalScale: 2 })
    type("1,250.5")
    expect(input.value).toBe("1,250.5")
    leave()

    expect(input.value).toBe("1.250,50")
  })

  it("has no thousands marks to trip over while it is edited", () => {
    const { input } = open("es", { initial: "1000" })
    expect(input.value).toBe("1.000")
    fireEvent.focus(input)

    // "1.000" with a digit less would be "1.00", which is one.
    expect(input.value).toBe("1000")
  })

  it("changes nothing when it is only visited", () => {
    const { input, onAmount, leave } = open("es", { initial: "1386.5" })
    fireEvent.focus(input)
    leave()

    expect(onAmount).not.toHaveBeenCalled()
  })

  it("is empty for nothing, which is not zero", () => {
    const { input, type } = open("es", { initial: "10" })

    expect(type("")).toEqual({ first: undefined, value: "", float: null })
    expect(input.value).toBe("")
  })

  it("is no longer marked wrong once it is corrected", () => {
    const { input, type } = open("es")
    const box = input.parentElement!
    type("abc")
    act(() => void input.checkValidity())
    expect(box.className).toContain("!shadow-borders-error")

    type("100")
    expect(box.className).not.toContain("!shadow-borders-error")
  })
})
