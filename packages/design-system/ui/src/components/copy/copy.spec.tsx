import { act, fireEvent, render, screen } from "@testing-library/react"
import * as React from "react"
import { vi } from "vitest"

import { TooltipProvider } from "../tooltip"
import { Copy } from "./copy"

vi.mock("copy-to-clipboard", () => ({ default: vi.fn() }))

const renderCopy = () =>
  render(
    <TooltipProvider>
      <Copy content="Hello world" />
    </TooltipProvider>
  )

describe("Copy", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("should render", () => {
    renderCopy()
    expect(screen.getByRole("button")).toBeInTheDocument()
  })

  // Pagly: a timer left running after unmount fired once the test environment was gone
  // ("window is not defined"), failing runs where every test passed (Pagly-Core/pagly-app#1225).
  it("leaves no timer running when unmounted before 500 ms", () => {
    vi.useFakeTimers()
    const { unmount } = renderCopy()

    act(() => {
      vi.advanceTimersByTime(100)
    })
    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })

  it("leaves no timer running when unmounted right after a copy", () => {
    vi.useFakeTimers()
    const { unmount } = renderCopy()

    fireEvent.click(screen.getByRole("button"))
    act(() => {
      vi.advanceTimersByTime(100)
    })
    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })
})
