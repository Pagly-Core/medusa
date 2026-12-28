// @vitest-environment jsdom
import { I18nProvider, LocaleNumberInput } from "@medusajs/ui"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { RefObject, useState } from "react"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("../../context", () => {
  const none = () => undefined
  return {
    useDataGridContext: () => ({
      anchor: null,
      setIsEditing: none,
      getWrapperFocusHandler: () => none,
      getWrapperMouseOverHandler: () => none,
      getInputChangeHandler: () => none,
      getIsCellSelected: () => true,
      getIsCellDragSelected: () => false,
      getCellMetadata: () => ({ id: "cell", field: "cell", type: "number" }),
    }),
  }
})

import { useDataGridCell } from "../use-data-grid-cell"

const Cell = () => {
  const [value, setValue] = useState<string | undefined>("10")
  const { renderProps } = useDataGridCell({
    context: { rowIndex: 0, columnIndex: 0 } as any,
  })
  const { ref, onBlur, onFocus } = renderProps.input
  return (
    <I18nProvider locale="es">
      <div data-testid="cell" tabIndex={0} {...renderProps.container.innerProps}>
        <LocaleNumberInput
          ref={ref as RefObject<HTMLInputElement>}
          onBlur={onBlur}
          onFocus={onFocus}
          value={value}
          onValueChange={setValue}
        />
      </div>
    </I18nProvider>
  )
}

afterEach(cleanup)

// "-5" typed on a chosen cell was 5, and ",5" was 5: the first key was lost.
it.each(["5", ",", ".", "-"])("typing on a cell starts with %s", (key) => {
  render(<Cell />)
  fireEvent.keyDown(screen.getByTestId("cell"), { key })

  const input = screen.getByRole<HTMLInputElement>("textbox")
  expect(input.value).toBe(key)
  expect(document.activeElement).toBe(input)
})

it.each(["ctrlKey", "metaKey", "altKey"])(
  "a shortcut starts nothing, as the browser's zoom out (%s)",
  (modifier) => {
    render(<Cell />)
    fireEvent.keyDown(screen.getByTestId("cell"), {
      key: "-",
      [modifier]: true,
    })

    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("10")
  }
)

it("a letter starts nothing", () => {
  render(<Cell />)
  fireEvent.keyDown(screen.getByTestId("cell"), { key: "a" })

  expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("10")
})
