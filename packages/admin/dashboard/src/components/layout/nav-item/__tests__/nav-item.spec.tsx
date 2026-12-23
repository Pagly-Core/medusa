// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { act, cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
}))

const sidebar = { desktop: true, rail: false, mobile: false, toggle: () => {} }
vi.mock("../../../../providers/sidebar-provider", () => ({
  useSidebar: () => sidebar,
}))

import { LayoutEditContext } from "../../../../providers/layout-edit-provider/layout-edit-context"
import { NavItem } from "../nav-item"

const NAV_ACTIONS_KEY = "__paglyNavActions"

const StoreActions = () => <button type="button">store actions</button>

const register = (actions: Record<string, unknown>) => {
  ;(globalThis as Record<string, unknown>)[NAV_ACTIONS_KEY] = actions
}

const renderItem = (to: string, { editMode = false } = {}) =>
  render(
    <MemoryRouter initialEntries={["/orders"]}>
      <TooltipProvider>
        <LayoutEditContext.Provider
          value={{
            editMode,
            orderChildren: (children) => children,
            setChildrenOrder: () => {},
            isHidden: () => false,
            toggleHidden: () => {},
          }}
        >
          <NavItem label="Online store" to={to} type="extension" />
        </LayoutEditContext.Provider>
      </TooltipProvider>
    </MemoryRouter>
  )

afterEach(() => {
  cleanup()
  delete (globalThis as Record<string, unknown>)[NAV_ACTIONS_KEY]
  sidebar.rail = false
})

describe("NavItem actions a plugin registers", () => {
  it("renders the actions registered for its route next to the link", () => {
    register({ "/online-store": StoreActions })

    renderItem("/online-store")

    const link = screen.getByRole("link", { name: "Online store" })
    const actions = screen.getByRole("button", { name: "store actions" })
    // Beside the link, not inside it, so clicking one never follows the link.
    expect(link.contains(actions)).toBe(false)
    expect(link.parentElement?.parentElement?.contains(actions)).toBe(true)
  })

  it("renders nothing extra for a route with no actions", () => {
    register({ "/online-store": StoreActions })

    renderItem("/orders")

    expect(screen.queryByRole("button", { name: "store actions" })).toBeNull()
  })

  it("renders nothing extra when no plugin registered any", () => {
    renderItem("/online-store")

    expect(screen.getByRole("link", { name: "Online store" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "store actions" })).toBeNull()
  })

  it("hides them while the layout is being edited", () => {
    register({ "/online-store": StoreActions })

    renderItem("/online-store", { editMode: true })

    expect(screen.queryByRole("button", { name: "store actions" })).toBeNull()
  })
})

/**
 * Pagly: a nav entry that stands for a tab group (Products › Organization)
 * stays highlighted on every tab of the group.
 */
describe("NavItem for a tab group", () => {
  const renderProductsAt = (pathname: string) =>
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
            <NavItem
              label="Products"
              to="/products"
              items={[
                { label: "Collections", to: "/collections" },
                { label: "Organization", to: "/categories" },
              ]}
            />
          </LayoutEditContext.Provider>
        </TooltipProvider>
      </MemoryRouter>
    )

  const isHighlighted = (name: string) =>
    screen
      .getAllByRole("link", { name })
      .some((link) => link.classList.contains("bg-[#5371E9]"))

  it.each([
    "/categories",
    "/product-options",
    "/product-types/ptyp_01",
    "/product-tags",
  ])("highlights Organization, not Products, on %s", (pathname) => {
    renderProductsAt(pathname)
    expect(isHighlighted("Organization")).toBe(true)
    expect(isHighlighted("Products")).toBe(false)
    expect(isHighlighted("Collections")).toBe(false)
  })
})

const renderOrdersAt = (pathname: string) =>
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
          <NavItem label="Orders" to="/orders" />
        </LayoutEditContext.Provider>
      </TooltipProvider>
    </MemoryRouter>
  )

/**
 * Pagly: on the sidebar's navy frame the current page is a pill in the brand
 * blue, and rows are 30px with 6px corners, 46px with 12px on a phone.
 */
describe("NavItem on the sidebar's frame", () => {
  it("marks the current page with a blue pill, white text and no shadow", () => {
    renderOrdersAt("/orders")
    const link = screen.getByRole("link", { name: "Orders" })
    expect(link.classList).toContain("bg-[#5371E9]")
    expect(link.className).toMatch(/(^| )lg:text-white( |$)/)
    expect(link.className).not.toMatch(/(^| )shadow-/)
  })

  it("is a 30px row with 6px corners on desktop, 46px with 12px on a phone", () => {
    renderOrdersAt("/products")
    const link = screen.getByRole("link", { name: "Orders" })
    for (const name of [
      "h-[46px]",
      "rounded-xl",
      "lg:h-[30px]",
      "lg:rounded-md",
    ]) {
      expect(link.classList).toContain(name)
    }
  })

  it("lightens on hover by a step the frame can show", () => {
    renderOrdersAt("/products")
    const link = screen.getByRole("link", { name: "Orders" })
    expect(link.classList).toContain("hover:bg-white/[0.08]")
  })

  it("keeps the current page's pill on hover", () => {
    renderOrdersAt("/orders")
    const link = screen.getByRole("link", { name: "Orders" })
    expect(link.classList).toContain("hover:bg-[#5371E9]")
    expect(link.classList).not.toContain("hover:bg-white/[0.08]")
  })
})

/** Pagly: on a phone a row with pages under it folds, and says so. */
describe("NavItem folding on a phone", () => {
  const renderWithPages = (items: { label: string; to: string }[]) =>
    render(
      <MemoryRouter initialEntries={["/orders"]}>
        <TooltipProvider>
          <NavItem label="Content" to="/content" items={items} />
        </TooltipProvider>
      </MemoryRouter>
    )

  it("shows a chevron on a row with pages under it", () => {
    renderWithPages([{ label: "Files", to: "/content/files" }])
    const fold = screen.getByRole("button", { name: "Content" })
    expect(fold.getAttribute("aria-expanded")).toBe("false")
    expect(fold.querySelector("[data-nav-chevron]")).toBeTruthy()
  })

  it("shows none on a row with nothing under it", () => {
    renderWithPages([])
    expect(screen.queryByRole("button")).toBeNull()
    expect(document.querySelector("[data-nav-chevron]")).toBeNull()
  })
})

/**
 * Pagly: a settings entry has no icon, so its nested pages indent from the
 * entry's 10px start; the setting padding used to win and set them flush.
 */
describe("NavItem nested settings pages", () => {
  it("indents a settings entry's nested pages under it", () => {
    render(
      <MemoryRouter initialEntries={["/settings/store/locations"]}>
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
            <NavItem
              type="setting"
              label="Store"
              to="/settings/store"
              items={[{ label: "Locations", to: "/settings/store/locations" }]}
            />
          </LayoutEditContext.Provider>
        </TooltipProvider>
      </MemoryRouter>
    )
    const nested = screen.getByRole("link", { name: "Locations" })
    expect(nested.classList).toContain("lg:ps-6")
    expect(nested.classList).not.toContain("lg:ps-2.5")
  })
})

/**
 * Pagly: on the collapsed sidebar a row is its icon alone (Figma 9527-1357).
 * It keeps its name for whoever cannot see the icon, and says it on hover.
 */
describe("the row of a plugin's page", () => {
  it("is the current one on its page and on the pages under its address, never on another's", () => {
    const row = (pathname: string) => {
      cleanup()
      render(
        <MemoryRouter initialEntries={[pathname]}>
          <TooltipProvider>
            <NavItem label="Envíos" to="/envios" type="extension" />
          </TooltipProvider>
        </MemoryRouter>
      )
      const link = screen.getByRole("link", { name: "Envíos" })
      return [
        link.getAttribute("aria-current"),
        link.classList.contains("bg-[#5371E9]"),
      ]
    }
    expect(row("/envios")).toEqual(["page", true])
    expect(row("/envios/retiros/1")).toEqual(["page", true])
    expect(row("/envios-viejos")).toEqual([null, false])
    expect(row("/orders")).toEqual([null, false])
  })
})

describe("NavItem on the rail", () => {
  const renderRail = (
    props: Partial<Parameters<typeof NavItem>[0]> = {},
    pathname = "/products"
  ) => {
    sidebar.rail = true
    return render(
      <MemoryRouter initialEntries={[pathname]}>
        <TooltipProvider delayDuration={0}>
          <NavItem label="Orders" to="/orders" {...props} />
        </TooltipProvider>
      </MemoryRouter>
    )
  }
  const dot = () => document.querySelector("[data-rail-dot]") as HTMLElement

  it("is still a link with its page's name", () => {
    renderRail()
    expect(screen.getByRole("link", { name: "Orders" })).toBeTruthy()
  })

  it("says its name when it has the keyboard or the pointer", async () => {
    renderRail()
    const link = screen.getByRole("link", { name: "Orders" })
    // jsdom says of no focus that it came from the keyboard.
    link.matches = (selector) => selector === ":focus-visible"
    act(() => link.focus())
    expect((await screen.findByRole("tooltip")).textContent).toContain("Orders")
  })

  it("says nothing more on the open sidebar, where the name is in sight", () => {
    renderRail()
    cleanup()
    sidebar.rail = false
    render(
      <MemoryRouter initialEntries={["/products"]}>
        <TooltipProvider delayDuration={0}>
          <NavItem label="Orders" to="/orders" />
        </TooltipProvider>
      </MemoryRouter>
    )
    act(() => screen.getByRole("link", { name: "Orders" }).focus())
    expect(screen.queryByRole("tooltip")).toBeNull()
  })

  it("turns the count into a dot: blue for what cannot wait, grey for what can", () => {
    renderRail({ status: { count: { value: 3, tone: "urgent", label: "3" } } })
    expect(dot().classList).toContain("bg-[#5371E9]")
    cleanup()
    renderRail({ status: { count: { value: 2, tone: "quiet", label: "2" } } })
    expect(dot().classList).toContain("bg-[#42505F]")
    cleanup()
    renderRail({ status: { count: { value: 0, tone: "quiet", label: "0" } } })
    expect(dot()).toBeNull()
  })

  it("keeps the dot in sight on the current page's blue pill", () => {
    renderRail(
      { status: { count: { value: 3, tone: "urgent", label: "3" } } },
      "/orders"
    )
    expect(dot().classList).toContain("bg-white")
  })

  it("lights the page's icon while one of the pages under it is open", () => {
    const items = [{ label: "Drafts", to: "/draft-orders" }]
    renderRail({ items }, "/draft-orders")
    // The first is the row; the second, the phone's own link inside the fold.
    const [row, inFold] = screen.getAllByRole("link", { name: "Orders" })
    expect(row.classList).toContain("bg-[#5371E9]")
    expect(inFold.closest("[data-rail-leaves]")).toBeTruthy()
    // The link that says so on the open sidebar is folded away with the rest.
    expect(row.getAttribute("aria-current")).toBe("page")
  })

  // Radix leaves `transition-duration: 0s` on what mounts open, so the pages
  // of an entry opened by its address jumped while the sidebar eased.
  it("folds the pages under a row on an element of its own, at the sidebar's pace", () => {
    const items = [{ label: "Drafts", to: "/draft-orders" }]
    renderRail({ items }, "/draft-orders")
    const fold = document.querySelector("[data-rail-leaves]") as HTMLElement
    expect(fold.hasAttribute("data-state")).toBe(false)
    expect(fold.parentElement!.getAttribute("data-state")).toBe("open")
    expect(fold.classList).toContain("duration-500")
    expect(fold.classList).toContain("motion-reduce:transition-none")
    // A transition of a variant's own would win over the two above.
    expect(fold.className).not.toMatch(/:transition-\[/)
  })
})
