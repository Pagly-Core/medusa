// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../providers/keybind-provider/hooks", () => ({
  useGlobalShortcuts: () => [],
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

  it.each(["/categories", "/product-options", "/product-types/ptyp_01", "/product-tags"])(
    "highlights Organization, not Products, on %s",
    (pathname) => {
      renderProductsAt(pathname)
      expect(isHighlighted("Organization")).toBe(true)
      expect(isHighlighted("Products")).toBe(false)
      expect(isHighlighted("Collections")).toBe(false)
    }
  )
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
    for (const name of ["h-[46px]", "rounded-xl", "lg:h-[30px]", "lg:rounded-md"]) {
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
        <NavItem label="Content" to="/content" items={items} />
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
