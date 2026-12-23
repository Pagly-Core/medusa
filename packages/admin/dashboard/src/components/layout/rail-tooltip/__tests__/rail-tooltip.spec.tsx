// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sidebar = { desktop: true, rail: true, mobile: false, toggle: () => {} }
vi.mock("../../../../providers/sidebar-provider", () => ({
  useSidebar: () => sidebar,
}))

import { RailTooltip } from "../rail-tooltip"

const ui = (content?: string) => (
  <TooltipProvider delayDuration={0} skipDelayDuration={0}>
    <RailTooltip content={content}>
      <button>row</button>
    </RailTooltip>
  </TooltipProvider>
)
const row = () => screen.getByRole("button")
const tip = () => screen.queryByRole("tooltip")
const point = () => fireEvent.pointerMove(row(), { pointerType: "mouse" })
const leave = () => fireEvent.pointerLeave(row().parentElement!)
const settle = () => act(() => vi.advanceTimersByTime(1000))

/** What the browser says of the focus: seen after the keyboard, not after the pointer. */
const matches = Element.prototype.matches
const focusSeen = (seen: boolean) => {
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (
    this: Element,
    selector: string
  ) {
    return selector === ":focus-visible" ? seen : matches.call(this, selector)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  sidebar.rail = true
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("RailTooltip", () => {
  it("says a row's name on the rail while it is pointed at", () => {
    render(ui("Pedidos"))
    point()
    settle()
    expect(tip()?.textContent).toBe("Pedidos")
  })

  // The review of the rail: a row hovered while the sidebar was open kept its
  // wish to open, so its name came out on the rail and never left.
  it("stays closed on collapsing over a row pointed at before", () => {
    sidebar.rail = false
    const { rerender } = render(ui("Pedidos"))
    point()
    settle()
    leave()
    settle()
    expect(tip()).toBeNull()

    sidebar.rail = true
    rerender(ui("Pedidos"))
    settle()
    expect(tip()).toBeNull()
  })

  it("closes for good once the sidebar opens", () => {
    const { rerender } = render(ui("Pedidos"))
    point()
    settle()
    sidebar.rail = false
    rerender(ui("Pedidos"))
    sidebar.rail = true
    rerender(ui("Pedidos"))
    settle()
    expect(tip()).toBeNull()
  })

  it("says the name to the keyboard, and not as a menu hands the focus back to the pointer", () => {
    render(ui("Pedidos"))
    focusSeen(false)
    act(() => row().focus())
    settle()
    expect(tip()).toBeNull()

    act(() => row().blur())
    focusSeen(true)
    act(() => row().focus())
    settle()
    expect(tip()?.textContent).toBe("Pedidos")
  })

  it("breaks a name or an email with no spaces, which would run over the page", () => {
    render(ui("a".repeat(68)))
    point()
    settle()
    expect(document.querySelector("[data-side]")!.className).toContain(
      "[overflow-wrap:anywhere]"
    )
  })

  it("shows nothing while the name is not read yet", () => {
    render(ui(undefined))
    point()
    settle()
    expect(tip()).toBeNull()
  })
})
