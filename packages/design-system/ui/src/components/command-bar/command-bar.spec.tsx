import { fireEvent, render, screen } from "@testing-library/react"
import * as React from "react"

import { CommandBar } from "./command-bar"

const open = (props: { shortcut?: string } = { shortcut: "p" }) => {
  const action = vi.fn()
  render(
    <CommandBar open>
      <CommandBar.Bar>
        <CommandBar.Command label="Prepare" action={action} {...props} />
      </CommandBar.Bar>
    </CommandBar>
  )
  return action
}

describe("CommandBar.Command", () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  it("runs by its button and by its key, in either case", () => {
    const action = open()

    fireEvent.click(screen.getByRole("button", { name: /Prepare/ }))
    fireEvent.keyDown(document.body, { key: "p" })
    fireEvent.keyDown(document.body, { key: "P" })

    expect(action).toHaveBeenCalledTimes(3)
  })

  it.each(["ctrlKey", "metaKey", "altKey"])(
    "leaves its key with %s to the browser",
    (modifier) => {
      const action = open()

      const untouched = fireEvent.keyDown(document.body, {
        key: "p",
        [modifier]: true,
      })

      expect(action).not.toHaveBeenCalled()
      expect(untouched).toBe(true)
    }
  )

  it("runs once while its key is held down", () => {
    const action = open()

    fireEvent.keyDown(document.body, { key: "p" })
    fireEvent.keyDown(document.body, { key: "p", repeat: true })

    expect(action).toHaveBeenCalledTimes(1)
  })

  it("has no key without a shortcut", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    let action: ReturnType<typeof open> | undefined
    expect(() => {
      action = open({})
    }).not.toThrow()

    const button = screen.getByRole("button", { name: "Prepare" })
    expect(button.querySelector("kbd")).toBeNull()
    fireEvent.keyDown(document.body, { key: "1" })
    expect(action).not.toHaveBeenCalled()
  })
})
