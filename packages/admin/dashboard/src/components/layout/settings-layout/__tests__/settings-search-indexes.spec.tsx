// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { ReactNode } from "react"
import { QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
}))
vi.hoisted(() => {
  const g = global as any
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
})

// The host answers 403 to the search indexes for everyone but a platform
// admin with no store open, and `/admin/tenants` says who is signed in.
const listIndexes = vi.hoisted(() => vi.fn())
const fetchHost = vi.hoisted(() => vi.fn())
vi.mock("../../../../lib/client", () => ({
  sdk: { admin: { search: { listIndexes } }, client: { fetch: fetchHost } },
}))
vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))
vi.mock("../../../../providers/permissions-provider", () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}))

const pluginPages: { label: string; to: string }[] = []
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
import { queryClient } from "../../../../lib/query-client"
import { SettingsSidebar } from "../settings-layout"

const renderSidebar = (pathname = "/settings/store") =>
  render(
    <QueryClientProvider client={queryClient}>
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
    </QueryClientProvider>
  )

afterEach(() => {
  cleanup()
  queryClient.clear()
  listIndexes.mockReset()
  fetchHost.mockReset()
})

const signedIn = (who: {
  is_platform_admin: boolean
  active_tenant_id: string | null
}) =>
  fetchHost.mockImplementation(async (path: string) => {
    if (path === "/admin/tenants") {
      return { tenants: [], ...who }
    }
    throw new Error(`unexpected request ${path}`)
  })

const settle = () => new Promise((resolve) => setTimeout(resolve, 1500))

// Both pages live in Advanced, which starts closed.
const openAdvanced = () => {
  const heading = screen.getByText("app.nav.settings.advanced")
  fireEvent.click(
    within(heading.parentElement as HTMLElement).getByRole("button")
  )
  expect(
    screen.getByRole("link", { name: "app.nav.tabs.apiKeys" })
  ).toBeTruthy()
}

// Pagly-Core/pagly-app#252: Workflows and Search indexes are the platform's.
// A store's owner or staff got a 403 for the indexes on every session, and a
// Workflows entry that opened an error. The user decided to hide both.
describe("the settings sidebar for a store's owner or staff", () => {
  it("never asks for the search indexes, and shows neither platform page", async () => {
    signedIn({ is_platform_admin: false, active_tenant_id: "tnt_1" })

    renderSidebar("/settings/store")
    await waitFor(() =>
      expect(fetchHost).toHaveBeenCalledWith("/admin/tenants")
    )
    await settle()
    openAdvanced()

    expect(listIndexes).not.toHaveBeenCalled()
    expect(screen.queryByText("searchIndexes.domain")).toBeNull()
    expect(screen.queryByText("workflowExecutions.domain")).toBeNull()
  }, 10000)

  it("asks for nothing and shows neither while it cannot tell who is signed in", async () => {
    fetchHost.mockRejectedValue(
      Object.assign(new Error("Server error"), { status: 500 })
    )

    renderSidebar("/settings/store")
    await waitFor(() => expect(fetchHost).toHaveBeenCalled())
    await settle()
    openAdvanced()

    expect(listIndexes).not.toHaveBeenCalled()
    expect(screen.queryByText("searchIndexes.domain")).toBeNull()
    expect(screen.queryByText("workflowExecutions.domain")).toBeNull()
  }, 10000)
})

describe("the settings sidebar for a platform admin", () => {
  it("in a store, shows Workflows but not the indexes, which the host refuses there", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: "tnt_1" })

    renderSidebar("/settings/store")
    openAdvanced()
    expect(await screen.findByText("workflowExecutions.domain")).toBeTruthy()
    await settle()

    expect(listIndexes).not.toHaveBeenCalled()
    expect(screen.queryByText("searchIndexes.domain")).toBeNull()
  }, 10000)

  it("with no store open, asks for the indexes once and shows both pages", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: null })
    listIndexes.mockResolvedValue({ indexes: [], enabled: true })

    renderSidebar("/settings/store")
    openAdvanced()
    expect(await screen.findByText("searchIndexes.domain")).toBeTruthy()
    expect(screen.getByText("workflowExecutions.domain")).toBeTruthy()
    cleanup()
    renderSidebar("/settings/users")
    openAdvanced()
    await screen.findByText("searchIndexes.domain")

    expect(listIndexes).toHaveBeenCalledTimes(1)
  }, 10000)

  it("with no store open and search off, asks once and does not retry", async () => {
    signedIn({ is_platform_admin: true, active_tenant_id: null })
    listIndexes.mockRejectedValue(
      Object.assign(new Error("Search is not configured"), { status: 404 })
    )

    renderSidebar("/settings/store")
    await waitFor(() => expect(listIndexes).toHaveBeenCalled())
    // The dashboard retries a failed query once, a second later.
    await settle()
    cleanup()
    renderSidebar("/settings/users")
    await settle()
    openAdvanced()

    expect(listIndexes).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("searchIndexes.domain")).toBeNull()
    expect(screen.getByText("workflowExecutions.domain")).toBeTruthy()
  }, 10000)
})
