// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
}))
vi.mock("../../../../hooks/api/search-indexes", () => ({
  useSearchIndexes: () => ({ enabled: true }),
}))
// A platform admin with no store open: every core page shows.
vi.mock("../../../../hooks/api/tenants", () => ({
  usePlatformPages: () => ({ workflows: true, searchIndexes: true }),
}))
vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))
vi.mock("../../../../providers/permissions-provider", () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}))

const pluginPages = [
  { label: "Equipo", to: "/settings/equipo" },
  { label: "Pagos", to: "/settings/pagos" },
  { label: "Checkout", to: "/settings/checkout" },
  { label: "Cuentas de clientes", to: "/settings/customer-accounts" },
  { label: "Notificaciones", to: "/settings/notifications" },
  { label: "Dominios", to: "/settings/domains" },
  { label: "Asistente IA", to: "/settings/asistente" },
  { label: "Envíos", to: "/settings/envios" },
]
vi.mock("../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getMenu: () => pluginPages }),
}))

// The composer is not under test: it hands the sections to the sidebar's own
// layout component, as the real one does when nothing is customized.
vi.mock("../../../layout-composer", async () => {
  const { SettingsSidebarLayoutComponent } = await import(
    "../settings-sidebar-layout-component"
  )
  const Entry = ({ children }: { id: string; children: ReactNode }) => (
    <>{children}</>
  )
  const LayoutComposer = ({
    sections,
  }: {
    sections: Record<string, ReactNode>
  }) => <SettingsSidebarLayoutComponent sections={sections} />
  return { LayoutComposer: Object.assign(LayoutComposer, { Entry }) }
})
vi.mock("../../user-menu", () => ({
  UserMenu: () => <div data-testid="user-menu" />,
}))
const sidebar = { desktop: true, mobile: false, toggle: vi.fn() }
vi.mock("../../../../providers/sidebar-provider", () => ({
  useSidebar: () => sidebar,
}))
vi.mock("../../shell", () => ({ Shell: () => null }))

import { LayoutEditContext } from "../../../../providers/layout-edit-provider/layout-edit-context"
import { SettingsSidebar } from "../settings-layout"

const renderSidebar = (pathname = "/settings/store") =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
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
          <SettingsSidebar />
        </LayoutEditContext.Provider>
      </TooltipProvider>
    </MemoryRouter>
  )

const links = () =>
  screen.getAllByRole("link").map((link) => link.textContent?.trim())

afterEach(() => {
  cleanup()
  sidebar.toggle.mockReset()
})

describe("the settings sidebar", () => {
  it("shows Store, Selling, Customers and Advanced, in that order", () => {
    renderSidebar()
    const headings = [
      "app.nav.settings.store",
      "app.nav.settings.sell",
      "app.nav.settings.customers",
      "app.nav.settings.advanced",
    ].map((key) => screen.getByText(key))
    for (let i = 1; i < headings.length; i++) {
      expect(
        headings[i - 1].compareDocumentPosition(headings[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
    }
  })

  it("lists the open groups' pages in order and folds Advanced", () => {
    renderSidebar()
    expect(links()).toEqual([
      "app.nav.settings.header",
      "app.nav.settings.storeGeneral",
      "users.domain",
      "stockLocations.domain",
      "Dominios",
      "Asistente IA",
      "Pagos",
      "Checkout",
      "app.nav.settings.shipping",
      "regions.domain",
      "taxRegions.domain",
      "salesChannels.domain",
      "Cuentas de clientes",
      "Notificaciones",
    ])
  })

  it("opens Advanced on request", () => {
    renderSidebar()
    const heading = screen.getByText("app.nav.settings.advanced")
    fireEvent.click(
      within(heading.parentElement as HTMLElement).getByRole("button")
    )
    expect(
      screen.getByRole("link", { name: "workflowExecutions.domain" })
    ).toBeTruthy()
    expect(
      screen.getByRole("link", { name: "app.nav.tabs.apiKeys" })
    ).toBeTruthy()
  })

  it("opens Advanced by itself while one of its pages is open", () => {
    renderSidebar("/settings/secret-api-keys")
    expect(
      screen.getByRole("link", { name: "app.nav.tabs.apiKeys" })
    ).toBeTruthy()
  })

  it("has no Developer or My account groups, and no profile", () => {
    renderSidebar()
    expect(screen.queryByText("app.nav.settings.developer")).toBeNull()
    expect(screen.queryByText("app.nav.settings.myAccount")).toBeNull()
    expect(screen.queryByRole("link", { name: "profile.domain" })).toBeNull()
  })

  it("narrows to the matching pages as the merchant types, folded ones too", () => {
    renderSidebar()
    const search = screen.getByRole("searchbox", {
      name: "app.nav.settings.search",
    })

    fireEvent.change(search, { target: { value: "workflow" } })

    expect(links()).toEqual([
      "app.nav.settings.header",
      "workflowExecutions.domain",
    ])
    expect(screen.queryByText("app.nav.settings.store")).toBeNull()

    fireEvent.change(search, { target: { value: "" } })
    expect(screen.getByText("app.nav.settings.store")).toBeTruthy()
  })

  it("clears the search once the merchant opens a result", () => {
    renderSidebar()
    const search = screen.getByRole("searchbox", {
      name: "app.nav.settings.search",
    })
    fireEvent.change(search, { target: { value: "notif" } })
    fireEvent.click(screen.getByRole("link", { name: "Notificaciones" }))

    expect((search as HTMLInputElement).value).toBe("")
    expect(screen.getByText("app.nav.settings.store")).toBeTruthy()
  })
})

/**
 * Pagly: the settings sidebar sits on the same navy frame as the main one,
 * hides itself from its own header, and draws no dashed lines.
 */
describe("the settings sidebar on the frame", () => {
  it("hides the desktop sidebar from a button beside Settings", () => {
    renderSidebar()
    const button = screen.getByRole("button", { name: "app.nav.sidebar.hide" })
    fireEvent.click(button)
    expect(sidebar.toggle).toHaveBeenCalledWith("desktop")
  })

  it("lightens the way back a step on hover", () => {
    renderSidebar()
    const back = screen.getByRole("link", { name: "app.nav.settings.header" })
    expect(back.classList).toContain("hover:bg-white/[0.08]")
  })

  it("draws no dashed lines under its header, between its groups or above the user", () => {
    const { container } = renderSidebar()
    expect(container.querySelectorAll('[role="separator"]')).toHaveLength(0)
  })

  it("scrolls the pages alone, between its header and the user's row", () => {
    const { container } = renderSidebar()
    const list = container.querySelector("[data-sidebar-scroll]") as HTMLElement
    expect(list.classList).toContain("overflow-y-auto")
    expect(
      list.contains(screen.getByRole("link", { name: "app.nav.settings.header" }))
    ).toBe(false)
    expect(
      list.contains(
        screen.getByRole("searchbox", { name: "app.nav.settings.search" })
      )
    ).toBe(false)
    expect(list.contains(screen.getByTestId("user-menu"))).toBe(false)
  })
})

/**
 * Pagly: a plugin settings page the plugin's hidden-nav hook names is left
 * out of the groups and of the search; without the hook every page shows.
 */
describe("settings pages the plugin hides", () => {
  afterEach(() => {
    cleanup()
    delete (globalThis as Record<string, unknown>).__paglyUseHiddenNav
  })

  it("leaves a hidden page out of its group and of the search", () => {
    ;(globalThis as Record<string, unknown>).__paglyUseHiddenNav = () =>
      new Set(["/settings/domains"])
    renderSidebar()

    expect(screen.queryByRole("link", { name: "Dominios" })).toBeNull()
    expect(screen.getByRole("link", { name: "Notificaciones" })).toBeTruthy()

    fireEvent.change(
      screen.getByRole("searchbox", { name: "app.nav.settings.search" }),
      { target: { value: "domin" } }
    )
    expect(screen.queryByRole("link", { name: "Dominios" })).toBeNull()
  })

  it("leaves out a hidden page once the answer comes in", () => {
    let hidden: ReadonlySet<string> = new Set()
    ;(globalThis as Record<string, unknown>).__paglyUseHiddenNav = () => hidden
    const { rerender } = renderSidebar()
    expect(screen.getByRole("link", { name: "Dominios" })).toBeTruthy()

    hidden = new Set(["/settings/domains"])
    rerender(
      <MemoryRouter initialEntries={["/settings/store"]}>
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
            <SettingsSidebar />
          </LayoutEditContext.Provider>
        </TooltipProvider>
      </MemoryRouter>
    )

    expect(screen.queryByRole("link", { name: "Dominios" })).toBeNull()
  })

  it("shows every page without the hook", () => {
    renderSidebar()

    expect(screen.getByRole("link", { name: "Dominios" })).toBeTruthy()
  })
})
