// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { PAGLY_LOGOTYPE } from "../../pagly-brand"
import { LogoBox } from "../logo-box"

afterEach(cleanup)

/**
 * Pagly: log in, password reset, invite and the two-step code open with the
 * Pagly logotype, in its blue, with no tile around it.
 */
describe("the sign-in logo", () => {
  it("is the logotype, named Pagly", () => {
    render(<LogoBox />)
    const logo = screen.getByRole("img", { name: "Pagly" })
    expect(logo.querySelector("svg")?.getAttribute("viewBox")).toBe(PAGLY_LOGOTYPE.viewBox)
    expect(logo.querySelector("path")?.getAttribute("d")).toBe(PAGLY_LOGOTYPE.d)
    expect(logo.className).not.toMatch(/bg-ui-button-neutral|shadow-buttons-neutral/)
  })

  it("shows a check beside it once the step is done", () => {
    const { container, rerender } = render(<LogoBox />)
    expect(container.querySelector("[data-logo-check]")).toBeNull()
    rerender(<LogoBox checked />)
    expect(container.querySelector("[data-logo-check]")).toBeTruthy()
  })
})
