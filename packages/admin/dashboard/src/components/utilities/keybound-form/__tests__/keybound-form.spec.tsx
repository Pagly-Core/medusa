// @vitest-environment jsdom
import { CurrencyInput } from "@medusajs/ui"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { KeyboardEvent } from "react"
import { Controller, FormProvider, useForm } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ChipInput } from "../../../inputs/chip-input"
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

describe("Ctrl+Enter while a field is being typed in", () => {
  /** A name kept when its field is left, as a grid's cells do, and tags. */
  const Fields = ({
    onKeyDown,
  }: {
    onKeyDown?: (event: KeyboardEvent<HTMLFormElement>) => void
  }) => {
    const form = useForm({ defaultValues: { name: "Taza", tags: ["a"] } })
    return (
      <FormProvider {...form}>
        <KeyboundForm
          onSubmit={form.handleSubmit((values) => onSubmit(values))}
          onKeyDown={onKeyDown}
        >
          <textarea
            aria-label="name"
            defaultValue="Taza"
            onBlur={(event) => form.setValue("name", event.target.value)}
          />
          <Controller
            control={form.control}
            name="tags"
            render={({ field }) => (
              <ChipInput {...field} variant="base" />
            )}
          />
          <button type="submit">Save</button>
        </KeyboundForm>
      </FormProvider>
    )
  }

  const typeIn = (field: HTMLElement, text: string) => {
    act(() => field.focus())
    fireEvent.change(field, { target: { value: text } })
  }
  const press = (field: HTMLElement, keys = {}) =>
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true, ...keys })
  const sent = async () => {
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit).toHaveBeenCalledTimes(1)
    return onSubmit.mock.calls[0][0]
  }

  it("sends what its field keeps when it is left", async () => {
    render(<Fields />)
    const name = screen.getByLabelText("name")
    typeIn(name, "Plato")
    press(name)

    expect(await sent()).toEqual({ name: "Plato", tags: ["a"] })
  })

  it("sends it with the Mac's key too, and a tag still being typed", async () => {
    render(<Fields />)
    const tags = document.querySelector<HTMLInputElement>('[name="tags"]')!
    typeIn(tags, "b")
    press(tags, { ctrlKey: false, metaKey: true })

    expect(await sent()).toEqual({ name: "Taza", tags: ["a", "b"] })
  })

  it("does so in a form that handles its own keys", async () => {
    render(
      <Fields
        onKeyDown={(event) =>
          event.key === "Enter" && event.currentTarget.requestSubmit()
        }
      />
    )
    const name = screen.getByLabelText("name")
    typeIn(name, "Plato")
    press(name)

    expect(await sent()).toEqual({ name: "Plato", tags: ["a"] })
  })

  it("sends it again with the same keys, when it came to nothing", async () => {
    render(<Fields />)
    const name = screen.getByLabelText("name")
    typeIn(name, "Plato")
    press(name)
    await sent()
    press(document.activeElement as HTMLElement)

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
  })

  it("stays in the field with Enter alone", () => {
    render(<Fields />)
    const name = screen.getByLabelText("name")
    typeIn(name, "Plato")
    press(name, { ctrlKey: false })

    expect(document.activeElement).toBe(name)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
