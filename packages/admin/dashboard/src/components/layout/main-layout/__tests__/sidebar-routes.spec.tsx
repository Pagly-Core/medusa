// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen, within } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

type MenuItem = {
  label: string
  to: string
  nested?: string
  items?: { label: string; to: string }[]
}

let menu: MenuItem[] = []
let stores: Record<string, unknown> = { isError: true }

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

vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
}))

vi.mock("../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getMenu: () => menu }),
}))

vi.mock("../../../../hooks/api", () => ({ useLogout: () => ({}) }))
vi.mock("../../../../hooks/api/store", () => ({ useStore: () => ({}) }))
vi.mock("../../../../hooks/api/tenants", () => ({
  useMyStores: () => stores,
  useSwitchStore: () => ({ mutate: () => {} }),
}))
vi.mock("../../../../lib/query-client", () => ({ queryClient: {} }))
vi.mock("../../../../providers/search-provider", () => ({
  useSearch: () => ({ toggleSearch: () => {} }),
}))
vi.mock("../../user-menu", () => ({ UserMenu: () => null }))
vi.mock("../../shell", () => ({ Shell: () => null }))

import { LayoutEditContext } from "../../../../providers/layout-edit-provider/layout-edit-context"
import { SidebarRoutes } from "../main-layout"
import { SIDEBAR_STATUS_HOOK_KEY } from "../../../../lib/sidebar-status"

const onlineStore: MenuItem = {
  label: "Tienda online",
  to: "/online-store",
  items: [{ label: "Preferencias", to: "/online-store/preferences" }],
}
const agents: MenuItem = {
  label: "Agentes",
  to: "/agents",
  items: [
    { label: "Mis agentes", to: "/agents/team" },
    { label: "Base de conocimiento", to: "/agents/knowledge-base" },
  ],
}
const finances: MenuItem = { label: "Finanzas", to: "/finances" }
const content: MenuItem = { label: "Contenido", to: "/content" }
const reports: MenuItem = { label: "Reportes", to: "/ui-views" }

const renderSidebar = (items: MenuItem[], pathname = "/orders") => {
  menu = items
  return render(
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
          <SidebarRoutes />
        </LayoutEditContext.Provider>
      </TooltipProvider>
    </MemoryRouter>
  )
}

/** Each group as its heading and the pages under it, top to bottom. */
const groups = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("[data-nav-group]")).map((group) => ({
    heading: group.querySelector("[data-nav-heading]")?.textContent ?? null,
    pages: Array.from(group.querySelectorAll("[data-nav-entry]")).map((el) =>
      el.getAttribute("data-nav-entry")
    ),
  }))

const entryIds = (container: HTMLElement) =>
  groups(container).flatMap((group) => group.pages)

const entry = (container: HTMLElement, to: string) =>
  container.querySelector(`[data-nav-entry="${to}"]`) as HTMLElement

afterEach(() => {
  cleanup()
  menu = []
  stores = { isError: true }
  delete (globalThis as Record<string, unknown>)[SIDEBAR_STATUS_HOOK_KEY]
})

/**
 * Pagly: the main sidebar in the Companion App's groups (Figma 9501-1717):
 * Home and the crew, then Sales, Store, Business and the sales channels.
 */
describe("the main sidebar's groups", () => {
  it("puts every page under its heading, in the design's order", () => {
    // Plugin order, as the dashboard sorts it by rank.
    const { container } = renderSidebar([
      finances,
      content,
      onlineStore,
      agents,
      reports,
    ])

    expect(groups(container)).toEqual([
      { heading: null, pages: ["/", "/agents"] },
      {
        heading: "app.nav.groups.sales",
        pages: ["/orders", "/customers", "/promotions"],
      },
      {
        heading: "app.nav.groups.store",
        pages: ["/products", "/inventory", "/content"],
      },
      { heading: "app.nav.groups.business", pages: ["/finances", "/ui-views"] },
      { heading: "app.nav.salesChannels", pages: ["/online-store"] },
    ])
  })

  it("shows no heading over nothing", () => {
    const { container } = renderSidebar([])

    expect(groups(container).map((group) => group.heading)).toEqual([
      null,
      "app.nav.groups.sales",
      "app.nav.groups.store",
    ])
  })

  it("still shows a plugin's page no group names, with the business pages", () => {
    const { container } = renderSidebar([
      { label: "Fidelidad", to: "/loyalty" },
      finances,
    ])

    expect(groups(container).at(-1)).toEqual({
      heading: "app.nav.groups.business",
      pages: ["/finances", "/loyalty"],
    })
  })

  it("shows a page once", () => {
    const { container } = renderSidebar([
      finances,
      content,
      onlineStore,
      agents,
      reports,
    ])
    const ids = entryIds(container)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each([
    ["/agents", "/agents/team", "Mis agentes"],
    ["/agents", "/agents/knowledge-base", "Base de conocimiento"],
    ["/online-store", "/online-store/preferences", "Preferencias"],
  ])("still renders %s's nested page under it", (to, pathname, label) => {
    const { container } = renderSidebar([onlineStore, agents], pathname)

    expect(
      within(entry(container, to)).getByRole("link", { name: label })
    ).toBeTruthy()
  })
})

/**
 * Pagly: what stands at a row's end comes from the plugin, through a hook on
 * globalThis: real counts, or nothing.
 */
describe("what a row says at its end", () => {
  const register = (status: unknown) => {
    ;(globalThis as Record<string, unknown>)[SIDEBAR_STATUS_HOOK_KEY] = () =>
      status
  }

  it("shows the plugin's count on its row, and says what it counts", () => {
    register({
      nav: {
        "/orders": {
          count: { value: 3, tone: "urgent", label: "3 por preparar" },
        },
      },
    })
    const { container } = renderSidebar([])

    const orders = within(entry(container, "/orders"))
    expect(orders.getByText("3")).toBeTruthy()
    expect(orders.getByRole("link", { name: /3 por preparar/ })).toBeTruthy()
    expect(
      entry(container, "/inventory").querySelector("[data-nav-count]")
    ).toBeNull()
  })

  it("shows no badge for a count of nothing", () => {
    register({
      nav: { "/orders": { count: { value: 0, tone: "urgent", label: "" } } },
    })
    const { container } = renderSidebar([])
    expect(container.querySelector("[data-nav-count]")).toBeNull()
  })

  it("keeps a long count short", () => {
    register({
      nav: {
        "/orders": {
          count: { value: 1204, tone: "urgent", label: "1204 por preparar" },
        },
      },
    })
    const { container } = renderSidebar([])
    expect(within(entry(container, "/orders")).getByText("99+")).toBeTruthy()
  })

  it("shows the crew's faces and how many more there are", () => {
    register({
      nav: {
        "/agents": {
          faces: {
            photos: ["a", "b", "c"].map((id) => ({
              src: `${id}.webp`,
              background: "#fff",
            })),
            more: 6,
          },
        },
      },
    })
    const { container } = renderSidebar([agents])
    const row = entry(container, "/agents")
    // Once in the desktop's link, once in the phone's fold.
    expect(row.querySelectorAll("a [data-nav-face]")).toHaveLength(3)
    expect(row.querySelector("a [data-nav-more]")?.textContent).toBe("+6")
    // Positioned as the faces are: the last one would paint over its plus.
    expect(row.querySelector("a [data-nav-more]")?.classList).toContain(
      "relative"
    )
  })

  it("says nothing without the plugin", () => {
    const { container } = renderSidebar([agents])
    expect(
      container.querySelector("[data-nav-count], [data-nav-face]")
    ).toBeNull()
  })
})

/** Pagly: the green dot by the online store, while it is open to visitors. */
describe("the online store's dot", () => {
  const withStore = (published_at: string | null) => {
    stores = {
      isError: false,
      data: {
        tenants: [
          { id: "t_1", name: "Tits", role: "owner", published_at },
          {
            id: "t_2",
            name: "Otra",
            role: "owner",
            published_at: "2026-12-01",
          },
        ],
        active_tenant_id: "t_1",
        is_platform_admin: false,
      },
    }
  }

  it("shows while the store is published", () => {
    withStore("2026-12-01T00:00:00.000Z")
    const { container } = renderSidebar([onlineStore])
    expect(
      entry(container, "/online-store").querySelector("[data-nav-live]")
    ).toBeTruthy()
  })

  it("does not show while the store asks for a password, nor before that is known", () => {
    withStore(null)
    const { container, unmount } = renderSidebar([onlineStore])
    expect(container.querySelector("[data-nav-live]")).toBeNull()
    unmount()

    stores = { isError: true }
    expect(
      renderSidebar([onlineStore]).container.querySelector("[data-nav-live]")
    ).toBeNull()
  })
})

/**
 * Pagly: categories, options, types and tags share one Organization entry
 * under Products.
 */
describe("the products entry in the main sidebar", () => {
  it("nests Collections, then Organization", () => {
    const { container } = renderSidebar([], "/products")

    const products = entry(container, "/products")
    const nested = within(products)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")])
    expect(nested).toEqual(
      expect.arrayContaining([
        ["collections.domain", "/collections"],
        ["app.nav.tabs.organization", "/categories"],
      ])
    )
    expect(nested.map((n) => n[0])).not.toContain("categories.domain")
    expect(nested.map((n) => n[0])).not.toContain("productOptions.domain")
  })

  it("stays open on a tab's page", () => {
    const { container } = renderSidebar([], "/product-tags")

    const products = entry(container, "/products")
    expect(
      within(products).getAllByRole("link", {
        name: "app.nav.tabs.organization",
      }).length
    ).toBeGreaterThan(0)
  })
})

/**
 * Pagly: a plugin entry the plugin's hidden-nav hook names is left out, top
 * level or nested under a core route; without the hook every entry shows.
 */
describe("entries the plugin hides", () => {
  const bankPromotions: MenuItem = {
    label: "Promociones bancarias",
    to: "/bank-promotions",
    nested: "/promotions",
  }
  const hide = (paths: string[] | undefined) => {
    ;(globalThis as Record<string, unknown>).__paglyUseHiddenNav = paths
      ? () => new Set(paths)
      : undefined
  }

  afterEach(() => hide(undefined))

  it("leaves out a hidden top-level entry", () => {
    hide(["/finances"])
    const { container } = renderSidebar([finances, content])

    expect(entryIds(container)).not.toContain("/finances")
    expect(entryIds(container)).toContain("/content")
  })

  it("leaves out a hidden entry nested under a core route", () => {
    hide(["/bank-promotions"])
    renderSidebar([bankPromotions], "/promotions")

    expect(
      screen.queryByRole("link", { name: "Promociones bancarias" })
    ).toBeNull()
  })

  it("leaves out a hidden page under an entry it shows, as search does", () => {
    hide(["/agents/knowledge-base"])
    renderSidebar([agents], "/agents/team")

    expect(screen.getByRole("link", { name: "Mis agentes" })).toBeTruthy()
    expect(
      screen.queryByRole("link", { name: "Base de conocimiento" })
    ).toBeNull()
    expect(agents.items).toHaveLength(2)
  })

  it("drops an entry nested under a core route once the answer comes in", () => {
    let hidden: ReadonlySet<string> = new Set()
    ;(globalThis as Record<string, unknown>).__paglyUseHiddenNav = () => hidden
    const { rerender } = renderSidebar([bankPromotions], "/promotions")
    expect(
      screen.getByRole("link", { name: "Promociones bancarias" })
    ).toBeTruthy()

    hidden = new Set(["/bank-promotions"])
    rerender(
      <MemoryRouter initialEntries={["/promotions"]}>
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
            <SidebarRoutes />
          </LayoutEditContext.Provider>
        </TooltipProvider>
      </MemoryRouter>
    )

    expect(
      screen.queryByRole("link", { name: "Promociones bancarias" })
    ).toBeNull()
  })

  it("shows every entry without the hook", () => {
    const { container } = renderSidebar(
      [finances, bankPromotions],
      "/promotions"
    )

    expect(entryIds(container)).toContain("/finances")
    expect(
      screen.getByRole("link", { name: "Promociones bancarias" })
    ).toBeTruthy()
  })
})
