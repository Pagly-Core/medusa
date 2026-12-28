// @vitest-environment jsdom
import { I18nProvider } from "@medusajs/ui"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { PercentageInput } from "../percentage-input"

afterEach(cleanup)

it("a percentage is read and written in the admin's language, not the browser's", () => {
  const onValueChange = vi.fn()
  render(
    <I18nProvider locale="es">
      <PercentageInput value="10.5" onValueChange={onValueChange} />
    </I18nProvider>
  )
  const input = screen.getByRole("textbox") as HTMLInputElement
  expect(input.value).toBe("10,50")

  fireEvent.change(input, { target: { value: "22,5" } })
  expect(onValueChange.mock.lastCall?.[0]).toBe("22.5")
  expect(onValueChange.mock.lastCall?.[2].float).toBe(22.5)
})
