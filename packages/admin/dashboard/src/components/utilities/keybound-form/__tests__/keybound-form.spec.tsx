// @vitest-environment jsdom
import { CurrencyInput } from "@medusajs/ui"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { KeyboundForm } from "../keybound-form"

const toastError = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      [key, ...Object.values(values ?? {})].join(": "),
  }),
}))
vi.mock("@medusajs/ui", async (load) => ({
  ...((await load()) as object),
  toast: { error: toastError },
}))

const onSubmit = vi.fn()

const Page = ({ values }: { values?: Record<string, unknown> }) => {
  const form = useForm({ defaultValues: values })
  return (
    <FormProvider {...form}>
      <KeyboundForm onSubmit={onSubmit} aria-label="form">
        {!values && <CurrencyInput code="uyu" symbol="$" aria-label="price" />}
        <button type="submit">Save</button>
      </KeyboundForm>
    </FormProvider>
  )
}

const type = (text: string) => {
  const input = screen.getByLabelText("price")
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
}

beforeEach(() => {
  onSubmit.mockReset()
  toastError.mockReset()
})
afterEach(cleanup)

describe("a form with a number that couldn't be read", () => {
  it("isn't sent with the button, and its field says why", () => {
    render(<Page />)
    type("1,2,3")
    fireEvent.click(screen.getByText("Save"))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole("alert").textContent).toBeTruthy()
  })

  it("isn't sent with Ctrl+Enter either", () => {
    render(<Page />)
    type("1,2,3")
    fireEvent.keyDown(screen.getByLabelText("price"), {
      key: "Enter",
      ctrlKey: true,
    })

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole("alert").textContent).toBeTruthy()
  })

  it("isn't sent when the number is out of sight, and it is named", () => {
    render(<Page values={{ prices: [{ uyu: "10" }, { uyu: "NaN:1,2,3" }] }} />)
    fireEvent.click(screen.getByText("Save"))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith(
      "validation.unreadNumbers: 1,2,3"
    )
  })

  it("is sent once it is put right", () => {
    render(<Page />)
    type("1,2,3")
    type("1.234,50")
    fireEvent.click(screen.getByText("Save"))

    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})
