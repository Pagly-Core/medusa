// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../../providers/sidebar-provider", () => ({
  useSidebar: () => ({
    desktop: true,
    rail: false,
    mobile: false,
    toggle: () => {},
  }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../hooks/api", () => ({
  useMe: () => ({
    user: { email: "rocio@pagly.test", first_name: "Rocío", last_name: "" },
    isPending: false,
    isError: false,
  }),
}))
vi.mock("../../../../hooks/use-sign-out", () => ({
  useSignOut: () => () => {},
}))
vi.mock("../../../../providers/theme-provider", () => ({
  useTheme: () => ({ theme: "light", setTheme: () => {} }),
}))

import { SIDEBAR_STATUS_HOOK_KEY } from "../../../../lib/sidebar-status"
import { UserMenu } from "../user-menu"

const register = (status: unknown) => {
  ;(globalThis as Record<string, unknown>)[SIDEBAR_STATUS_HOOK_KEY] = () =>
    status
}

const row = () => {
  render(
    <MemoryRouter>
      <TooltipProvider>
        <UserMenu />
      </TooltipProvider>
    </MemoryRouter>
  )
  return screen.getByRole("button")
}

afterEach(() => {
  cleanup()
  delete (globalThis as Record<string, unknown>)[SIDEBAR_STATUS_HOOK_KEY]
})

/** Pagly: the user's row at the sidebar's foot (Figma 9501-1717). */
describe("the user's row", () => {
  it("shows the initial and the email", () => {
    expect(row().textContent).toBe("Rrocio@pagly.test")
  })

  it("shows the store's credits under the email, as the plugin says them", () => {
    register({ credits: { label: "2.000 créditos", icon: "coin.png" } })
    const trigger = row()
    expect(trigger.textContent).toContain("2.000 créditos")
    expect(trigger.querySelector("img")?.getAttribute("src")).toBe("coin.png")
  })

  it("keeps the credits' place, closed, so their arrival never jumps", () => {
    const place = (trigger: HTMLElement) =>
      trigger.querySelector("[data-credits-place]") as HTMLElement
    const empty = row()
    expect(place(empty).classList).toContain("grid-rows-[0fr]")
    cleanup()

    register({ credits: { label: "2.000 créditos", icon: "coin.png" } })
    expect(place(row()).classList).toContain("grid-rows-[1fr]")
  })

  it("shows no credits where the plugin gives none", () => {
    register({ nav: {} })
    const trigger = row()
    expect(trigger.querySelector("img")).toBeNull()
    expect(trigger.querySelector("[data-user-credits]")).toBeNull()
  })
})
