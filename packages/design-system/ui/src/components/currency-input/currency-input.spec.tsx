import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as React from "react"

import { I18nProvider } from "@/components/i18n-provider"
import { CurrencyInput } from "./currency-input"

// The browser these run in reads numbers the American way; what decides is the
// language the admin is in.

type Amount = { value: string; float: number | null }

const Field = ({
  initial = "",
  onAmount,
}: {
  initial?: string
  onAmount: (amount: Amount & { first?: string }) => void
}) => {
  const [value, setValue] = React.useState(initial)

  return (
    <CurrencyInput
      aria-label="amount"
      code="uyu"
      symbol="$"
      decimalScale={2}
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

const open = (locale: string, initial?: string) => {
  const onAmount = vi.fn()
  render(
    <I18nProvider locale={locale}>
      <Field initial={initial} onAmount={onAmount} />
    </I18nProvider>
  )
  const input = screen.getByLabelText<HTMLInputElement>("amount")

  return {
    input,
    type: (text: string) => {
      fireEvent.change(input, { target: { value: text } })
      return onAmount.mock.lastCall?.[0]
    },
  }
}

describe("CurrencyInput in the admin's language", () => {
  afterEach(cleanup)

  it("reads 1.000 as a thousand in Spanish", () => {
    const { input, type } = open("es")

    expect(type("1.000")).toEqual({ first: "1000", value: "1000", float: 1000 })
    expect(input.value).toBe("1.000")
  })

  it("reads 7511,74 with its cents in Spanish", () => {
    const { input, type } = open("es")

    expect(type("7511,74")).toEqual({
      first: "7511.74",
      value: "7511.74",
      float: 7511.74,
    })
    expect(input.value).toBe("7.511,74")
  })

  it("keeps the comma while the cents are being typed", () => {
    const { input, type } = open("es")

    expect(type("7511,")).toEqual({
      first: "7511.",
      value: "7511.",
      float: 7511,
    })
    expect(input.value).toBe("7.511,")
  })

  it("shows the amount it is given the way the language writes it", () => {
    expect(open("es", "1386.50").input.value).toBe("1.386,50")
    cleanup()
    expect(open("en", "1386.50").input.value).toBe("1,386.50")
  })

  it("gives the same text for the same amount in English", () => {
    const { input, type } = open("en")

    expect(type("7,511.74")).toEqual({
      first: "7511.74",
      value: "7511.74",
      float: 7511.74,
    })
    expect(input.value).toBe("7,511.74")
  })

  it("gives the same text once the field is left", () => {
    const { input, type } = open("es")
    type("1.250,5")
    fireEvent.blur(input)

    expect(input.value).toBe("1.250,50")
  })
})
