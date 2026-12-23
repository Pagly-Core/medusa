// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { PropsWithChildren, ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

const sidebar = { desktop: true, rail: false, mobile: false, toggle: vi.fn() }
let canReadStore = true
let storeLoads = false

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
}))
vi.mock("../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getMenu: () => [] }),
}))
vi.mock("../../../layout-composer", () => {
  const Entry = ({ id, children }: { id: string; children: ReactNode }) => (
    <div data-entry-id={id}>{children}</div>
  )
  const LayoutComposer = ({
    sections,
  }: {
    sections: Record<string, ReactNode>
  }) => <div>{sections.main}</div>
  return { LayoutComposer: Object.assign(LayoutComposer, { Entry }) }
})
vi.mock("../../../../hooks/api", () => ({ useLogout: () => ({}) }))
vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({
    store: storeLoads ? undefined : { name: "Tits" },
    isPending: storeLoads,
    isError: false,
    error: null,
  }),
}))
// The store list is Pagly's route; here it answers nothing (store-menu.spec covers it).
vi.mock("../../../../hooks/api/tenants", () => ({
  useMyStores: () => ({ isError: true }),
  useSwitchStore: () => ({ mutate: () => {}, isPending: false }),
}))
vi.mock("../../../../hooks/use-sign-out", () => ({
  useSignOut: () => () => {},
}))
vi.mock("../../../../lib/query-client", () => ({ queryClient: {} }))
vi.mock("../../../../providers/search-provider", () => ({
  useSearch: () => ({ toggleSearch: () => {} }),
}))
vi.mock("../../../../providers/sidebar-provider", () => ({
  useSidebar: () => sidebar,
}))
vi.mock("../../../common/permission-guard", () => ({
  PermissionGuard: ({ children }: PropsWithChildren) =>
    canReadStore ? <>{children}</> : null,
}))
vi.mock("../../user-menu", () => ({
  UserMenu: () => <div data-testid="user-menu" />,
}))
vi.mock("../../shell", () => ({
  Shell: ({ children }: PropsWithChildren) => <>{children}</>,
}))

import { LayoutEditContext } from "../../../../providers/layout-edit-provider/layout-edit-context"
import { MainLayout } from "../main-layout"

const renderSidebar = () =>
  render(
    <MemoryRouter initialEntries={["/"]}>
      <TooltipProvider>
        <LayoutEditContext.Provider
          value={{
            editMode: false,
            orderChildren: (children) => children,
            setChildrenOrder: () => {},
            isHidden: () => false,
            toggleHidden: () => {},
          }}
        >
          <MainLayout />
        </LayoutEditContext.Provider>
      </TooltipProvider>
    </MemoryRouter>
  )

const storeTrigger = () => screen.getByRole("button", { name: "Tits" })

const hideButton = () =>
  screen.getByRole("button", { name: "app.nav.sidebar.hide" })

/** The part of the sidebar that scrolls: the list alone. */
const list = () => screen.getByRole("navigation")

afterEach(() => {
  cleanup()
  canReadStore = true
  storeLoads = false
  sidebar.toggle.mockReset()
})

/**
 * Pagly: the main sidebar's header shows the Pagly logo where the store's
 * initial was, next to the store's name, and opens the store's menu.
 */
describe("the main sidebar's header", () => {
  it("shows the Pagly logo and the store's name as the store menu's trigger", () => {
    renderSidebar()
    // Named by the store alone: the logo beside the name is decoration.
    const trigger = storeTrigger()
    expect(trigger.querySelector("[data-pagly-logo]")).toBeTruthy()
    expect(within(trigger).queryByRole("img")).toBeNull()
    expect(within(trigger).getByText("Tits")).toBeTruthy()
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu")
    // The store's initial in a grey square is gone.
    expect(within(trigger).queryByText("T")).toBeNull()
  })

  it("opens the store menu with the store and its settings; signing out is in the user menu", async () => {
    renderSidebar()
    fireEvent.keyDown(storeTrigger(), { key: "ArrowDown" })

    const menu = await screen.findByRole("menu")
    expect(within(menu).getByText("Tits")).toBeTruthy()
    expect(
      within(menu).getByRole("menuitem", { name: "app.nav.main.storeSettings" })
    ).toBeTruthy()
    expect(
      within(menu).queryByRole("menuitem", { name: "app.menus.actions.logout" })
    ).toBeNull()
  })

  it("hides the desktop sidebar from a button beside the store", () => {
    renderSidebar()
    const button = hideButton()
    // Desktop only: on a phone the sidebar is a sheet with its own close button.
    expect(button.classList).toContain("hidden")
    expect(button.classList).toContain("lg:flex")
    fireEvent.click(button)
    expect(sidebar.toggle).toHaveBeenCalledWith("desktop")
  })

  it("leaves the hide button's focus ring whole", () => {
    renderSidebar()
    expect(hideButton().parentElement!.className).not.toContain(
      "overflow-hidden"
    )
  })

  it("keeps the hide button for someone who cannot read the store", () => {
    canReadStore = false
    renderSidebar()
    expect(screen.queryByRole("button", { name: /Tits/ })).toBeNull()
    expect(hideButton()).toBeTruthy()
  })

  it("lightens the frame a step on hover and while its menu is open", () => {
    renderSidebar()
    const classes = storeTrigger().classList
    expect(classes).toContain("hover:bg-white/[0.08]")
    expect(classes).toContain("data-[state=open]:bg-white/[0.08]")
  })

  // The user, 2026-12-21: 'Do not add "Tienda publicada" under the store name'.
  it("says nothing under the store's name", () => {
    renderSidebar()
    expect(storeTrigger().textContent).toBe("Tits")
  })

  it("stays put while the list scrolls, with the search under it", () => {
    renderSidebar()
    expect(list().contains(storeTrigger())).toBe(false)
    expect(
      list().contains(
        screen.getByRole("button", { name: /app\.search\.label/ })
      )
    ).toBe(false)
  })
})

/**
 * Pagly: while the store's name loads, its placeholder is as wide as the room
 * there is. A fixed 120px made the header, and every row with it, wider than
 * the sidebar: the current page's pill and the agents' faces ran under the
 * page (the user's screenshot, 2026-12-23).
 */
describe("the main sidebar while it loads", () => {
  it("never grows wider than its column", () => {
    storeLoads = true
    const { container } = renderSidebar()
    expect(container.querySelector("aside")?.classList).toContain("min-w-0")
    const placeholder = container.querySelector(".animate-pulse") as HTMLElement
    expect(placeholder.classList).toContain("w-full")
    expect(placeholder.className).not.toMatch(/(^| )w-\[/)
  })
})

describe("the main sidebar's body", () => {
  it("draws no dashed lines between the header, the list and the user", () => {
    const { container } = renderSidebar()
    expect(container.querySelectorAll('[role="separator"]')).toHaveLength(0)
  })

  it("sets search as a pale field with an edge, its shortcut in a chip", () => {
    renderSidebar()
    const search = screen.getByRole("button", { name: /app\.search\.label/ })
    expect(search.classList).toContain("lg:bg-white/10")
    expect(search.classList).toContain("lg:border-white/20")
    expect(search.querySelector("kbd")?.classList).toContain("border-[0.5px]")
  })

  it("scrolls the list alone, over Settings and the user's row", () => {
    renderSidebar()
    expect(list().classList).toContain("overflow-y-auto")
    const settings = screen.getByRole("link", {
      name: "app.nav.settings.header",
    })
    expect(list().contains(settings)).toBe(false)
    expect(list().contains(screen.getByTestId("user-menu"))).toBe(false)
  })
})
