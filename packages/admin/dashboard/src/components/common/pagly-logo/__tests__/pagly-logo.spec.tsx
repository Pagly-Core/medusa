// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { PaglyLogo } from "../pagly-logo"

afterEach(cleanup)

/**
 * Pagly: the logo names itself where it stands alone, and stays out of the
 * way of assistive tech beside a name that already says what the control is.
 */
describe("the Pagly logo", () => {
  it("is an image named Pagly when it stands alone", () => {
    render(<PaglyLogo />)
    expect(screen.getByRole("img", { name: "Pagly" })).toBeTruthy()
  })

  // The Companion App's sidebar (Figma 9501-1717, and 9519-3743 on a phone).
  it("is the navy mark on its lime tile: 30px, round and 38px on a phone", () => {
    const { container } = render(<PaglyLogo />)
    const logo = container.querySelector("[data-pagly-logo]")!
    expect(logo.querySelector("rect")?.getAttribute("fill")).toBe("#D1E34A")
    expect(logo.querySelector("path")?.getAttribute("fill")).toBe("#132439")
    for (const name of ["size-[38px]", "rounded-full", "lg:size-[30px]", "lg:rounded-md"]) {
      expect(logo.classList).toContain(name)
    }
  })

  it("is hidden from assistive tech when decorative", () => {
    const { container } = render(<PaglyLogo decorative />)
    expect(screen.queryByRole("img")).toBeNull()
    const logo = container.querySelector("[data-pagly-logo]")
    expect(logo).toBeTruthy()
    expect(logo?.getAttribute("aria-hidden")).toBe("true")
  })
})
