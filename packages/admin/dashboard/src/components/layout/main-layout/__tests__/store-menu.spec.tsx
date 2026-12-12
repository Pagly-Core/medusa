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
import { PropsWithChildren, ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { MyStores, MyStore } from "../../../../hooks/api/tenants"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) =>
      opts?.count !== undefined ? `${key}:${opts.count}` : key,
  }),
}))
vi.mock("../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getMenu: () => [] }),
}))
vi.mock("../../../layout-composer", () => {
  const Entry = ({ children }: { id: string; children: ReactNode }) => (
    <>{children}</>
  )
  const LayoutComposer = ({
    sections,
  }: {
    sections: Record<string, ReactNode>
  }) => <div>{sections.main}</div>
  return { LayoutComposer: Object.assign(LayoutComposer, { Entry }) }
})
vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({
    store: { name: "Android Homme" },
    isPending: false,
    isError: false,
    error: null,
  }),
}))
vi.mock("../../../../hooks/use-sign-out", () => ({
  useSignOut: () => () => {},
}))
vi.mock("../../../../providers/search-provider", () => ({
  useSearch: () => ({ toggleSearch: () => {} }),
}))
vi.mock("../../../../providers/sidebar-provider", () => ({
  useSidebar: () => ({ desktop: true, mobile: false, toggle: () => {} }),
}))
vi.mock("../../../common/permission-guard", () => ({
  PermissionGuard: ({ children }: PropsWithChildren) => <>{children}</>,
}))
vi.mock("../../user-menu", () => ({
  UserMenu: () => <div data-testid="user-menu" />,
}))
vi.mock("../../shell", () => ({
  Shell: ({ children }: PropsWithChildren) => <>{children}</>,
}))

let stores: { data?: MyStores; isError: boolean } = { isError: false }
let reads = 0
const switchStore = vi.fn()
vi.mock("../../../../hooks/api/tenants", () => ({
  useMyStores: () => {
    reads += 1
    return stores
  },
  useSwitchStore: () => ({ mutate: switchStore, isPending: false }),
}))

import { LayoutEditContext } from "../../../../providers/layout-edit-provider/layout-edit-context"
import { MainLayout } from "../main-layout"

const store = (id: string, name: string, extra: Partial<MyStore> = {}): MyStore => ({
  id,
  name,
  role: "owner",
  published_at: "2026-12-01T00:00:00Z",
  ...extra,
})

const answer = (tenants: MyStore[], extra: Partial<MyStores> = {}) => {
  stores = {
    isError: false,
    data: {
      tenants,
      active_tenant_id: tenants[0]?.id ?? null,
      is_platform_admin: false,
      ...extra,
    },
  }
}

const renderLayout = () =>
  render(
    <MemoryRouter initialEntries={["/orders"]}>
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

const openMenu = async () => {
  renderLayout()
  fireEvent.keyDown(screen.getByRole("button", { name: "Android Homme" }), {
    key: "ArrowDown",
  })
  return screen.findByRole("menu")
}

const storeRows = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole("menuitem")
    .filter((item) => item.hasAttribute("data-store-row"))

afterEach(() => {
  cleanup()
  stores = { isError: false }
  reads = 0
  switchStore.mockReset()
})

/**
 * Pagly: the store button at the top of the sidebar lists the person's
 * stores, like Shopify's store switcher. The sidebar's "Tiendas" page is
 * reached from here ("Administrar tiendas"); signing out lives in the user
 * menu at the foot only.
 */
describe("the store menu", () => {
  it("lists the stores with the current one first and checked, each with the person's role", async () => {
    answer(
      [
        store("t_2", "Casa Lumbre", { role: "staff" }),
        store("t_1", "Android Homme"),
      ],
      { active_tenant_id: "t_1" }
    )
    const menu = await openMenu()
    expect(within(menu).getByText("app.nav.main.stores")).toBeTruthy()
    const rows = storeRows(menu)
    expect(rows.map((row) => row.getAttribute("data-store-row"))).toEqual([
      "t_1",
      "t_2",
    ])
    expect(rows[0].getAttribute("aria-current")).toBe("true")
    expect(rows[0].querySelector("[data-current-mark]")).toBeTruthy()
    expect(rows[1].getAttribute("aria-current")).toBeNull()
    expect(within(rows[0]).getByText("app.nav.main.roles.owner")).toBeTruthy()
    expect(within(rows[1]).getByText("app.nav.main.roles.staff")).toBeTruthy()
  })

  it("never shows a store's slug or shard", async () => {
    answer([store("t_1", "Android Homme", { slug: "android-homme", shard: 0 } as any)])
    const menu = await openMenu()
    expect(within(menu).queryByText("android-homme")).toBeNull()
    expect(within(menu).queryByText("0")).toBeNull()
  })

  it("marks a store that still asks for a password as unpublished", async () => {
    answer([
      store("t_1", "Android Homme"),
      store("t_3", "Moonrakers", { published_at: null }),
    ])
    const menu = await openMenu()
    const [current, other] = storeRows(menu)
    expect(within(current).queryByText("app.nav.main.unpublished")).toBeNull()
    expect(within(other).getByText("app.nav.main.unpublished")).toBeTruthy()
  })

  it("switches to another store", async () => {
    answer([store("t_1", "Android Homme"), store("t_2", "Casa Lumbre")])
    const menu = await openMenu()
    fireEvent.click(storeRows(menu)[1])
    expect(switchStore).toHaveBeenCalledWith("t_2", expect.anything())
  })

  it("does nothing when the current store is picked", async () => {
    answer([store("t_1", "Android Homme"), store("t_2", "Casa Lumbre")])
    const menu = await openMenu()
    fireEvent.click(storeRows(menu)[0])
    expect(switchStore).not.toHaveBeenCalled()
  })

  it("offers the stores page and the store settings, and no sign out", async () => {
    answer([store("t_1", "Android Homme")])
    const menu = await openMenu()
    const manage = within(menu).getByRole("menuitem", {
      name: "app.nav.main.manageStores",
    })
    expect(manage.getAttribute("href")).toBe("/tenants")
    const settings = within(menu).getByRole("menuitem", {
      name: "app.nav.main.storeSettings",
    })
    expect(settings.getAttribute("href")).toBe("/settings/store")
    expect(
      within(menu).queryByRole("menuitem", { name: "app.menus.actions.logout" })
    ).toBeNull()
  })

  it("shows one store with its check, the stores page and the settings", async () => {
    answer([store("t_1", "Android Homme")])
    const menu = await openMenu()
    expect(storeRows(menu)).toHaveLength(1)
    expect(within(menu).queryByRole("textbox")).toBeNull()
  })

  it("adds a search from six stores, shows five and counts the rest", async () => {
    answer(
      ["Android Homme", "Bruma", "Casa Lumbre", "Fila", "Moonrakers", "Terra", "Albura"].map(
        (name, i) => store(`t_${i}`, name)
      )
    )
    const menu = await openMenu()
    expect(storeRows(menu)).toHaveLength(5)
    expect(within(menu).getByText("app.nav.main.moreStores:2")).toBeTruthy()

    const search = within(menu).getByRole("textbox", {
      name: "app.nav.main.searchStores",
    })
    fireEvent.change(search, { target: { value: "ter" } })
    expect(storeRows(menu).map((row) => row.textContent)).toEqual([
      expect.stringContaining("Terra"),
    ])
    expect(within(menu).queryByText(/app\.nav\.main\.moreStores/)).toBeNull()

    fireEvent.change(search, { target: { value: "zzz" } })
    expect(storeRows(menu)).toHaveLength(0)
    expect(within(menu).getByText("app.nav.main.noStoresMatch")).toBeTruthy()
  })

  it("keeps typed letters in the search instead of jumping between items", async () => {
    answer(
      ["Android Homme", "Bruma", "Casa Lumbre", "Fila", "Moonrakers", "Terra"].map(
        (name, i) => store(`t_${i}`, name)
      )
    )
    const menu = await openMenu()
    const search = within(menu).getByRole("textbox")
    const event = new KeyboardEvent("keydown", { key: "b", bubbles: true })
    const stop = vi.spyOn(event, "stopPropagation")
    search.dispatchEvent(event)
    expect(stop).toHaveBeenCalled()
  })

  it("lets arrows, Tab and Escape leave the search for the menu", async () => {
    answer(
      ["Android Homme", "Bruma", "Casa Lumbre", "Fila", "Moonrakers", "Terra"].map(
        (name, i) => store(`t_${i}`, name)
      )
    )
    const menu = await openMenu()
    const search = within(menu).getByRole("textbox")
    for (const key of ["ArrowDown", "ArrowUp", "Tab", "Escape"]) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true })
      const stop = vi.spyOn(event, "stopPropagation")
      search.dispatchEvent(event)
      expect(stop).not.toHaveBeenCalled()
    }
  })

  it("puts the cursor in the search when the menu opens", async () => {
    answer(
      ["Android Homme", "Bruma", "Casa Lumbre", "Fila", "Moonrakers", "Terra"].map(
        (name, i) => store(`t_${i}`, name)
      )
    )
    const menu = await openMenu()
    const search = within(menu).getByRole("textbox")
    await waitFor(() => expect(document.activeElement).toBe(search))
  })

  it("reads the store list before the menu first opens", () => {
    answer([store("t_1", "Android Homme")])
    renderLayout()
    expect(screen.queryByRole("menu")).toBeNull()
    expect(reads).toBeGreaterThan(0)
  })

  it("draws a whole first character as the store's initial", async () => {
    answer([store("t_1", "Android Homme"), store("t_2", "\u{1F33F} Verde")])
    const menu = await openMenu()
    const avatar = storeRows(menu)[1].querySelector("[aria-hidden]")
    expect(avatar?.textContent).toBe("\u{1F33F}")
  })

  it("gives a platform admin the platform view", async () => {
    answer(
      [store("t_1", "Android Homme", { role: null }), store("t_2", "Bruma", { role: null })],
      { is_platform_admin: true, active_tenant_id: "t_1" }
    )
    const menu = await openMenu()
    const platform = within(menu).getByRole("menuitem", {
      name: /app\.nav\.main\.platformView/,
    })
    expect(within(storeRows(menu)[0]).getByText("app.nav.main.roles.platform")).toBeTruthy()
    fireEvent.click(platform)
    expect(switchStore).toHaveBeenCalledWith(null, expect.anything())
  })

  it("falls back to the current store alone when the store list can't be read", async () => {
    stores = { isError: true }
    const menu = await openMenu()
    const rows = storeRows(menu)
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain("Android Homme")
    expect(rows[0].getAttribute("aria-current")).toBe("true")
    // No stores page without the list: the route may not exist (plain core).
    expect(
      within(menu).queryByRole("menuitem", { name: "app.nav.main.manageStores" })
    ).toBeNull()
    expect(
      within(menu).getByRole("menuitem", { name: "app.nav.main.storeSettings" })
    ).toBeTruthy()
  })
})
