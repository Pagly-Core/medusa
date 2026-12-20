// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import path from "node:path"
import { renderHook } from "@testing-library/react"
import i18next from "i18next"
import { ReactNode } from "react"
import { I18nextProvider, initReactI18next } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

type MenuItem = {
  label: string
  to: string
  nested?: string
  translationNs?: string
  items?: MenuItem[]
}

// What a plugin's `defineRouteConfig` pages look like once the dashboard
// app has built its menus: children under their parent's `items`.
const menus: Record<string, MenuItem[]> = {
  coreExtensions: [
    {
      label: "loyalty.giftCards.domain",
      to: "/gift-cards",
      nested: "/products",
      translationNs: "plugin",
    },
    {
      label: "finances.domain",
      to: "/finances",
      translationNs: "plugin",
      items: [
        {
          label: "finances.tabs.transactions",
          to: "/finances/transactions",
          translationNs: "plugin",
        },
      ],
    },
    // A plugin page with no namespace keeps its label as written.
    { label: "Tienda online", to: "/online-store" },
    // Already a "jump to" entry from the search registry.
    { label: "orders.domain", to: "/orders", translationNs: "plugin" },
  ],
  settingsExtensions: [
    {
      label: "checkout.domain",
      to: "/settings/checkout",
      translationNs: "plugin",
    },
  ],
}

vi.mock("../../extension-provider", () => ({
  useExtension: () => ({ getMenu: (key: string) => menus[key] ?? [] }),
}))
vi.mock("../../../hooks/use-sign-out", () => ({
  useSignOut: () => () => {},
}))
// Who is signed in, as `/admin/tenants` tells it: a platform admin by default.
const platform = vi.hoisted(() => ({ workflows: true, searchIndexes: true }))
vi.mock("../../../hooks/api/tenants", () => ({
  usePlatformPages: () => platform,
}))

import { useGlobalShortcuts } from "../hooks"

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: "es",
  resources: {
    es: {
      translation: {},
      plugin: {
        loyalty: { giftCards: { domain: "Tarjetas de regalo" } },
        finances: {
          domain: "Finanzas",
          tabs: { transactions: "Transacciones" },
        },
        checkout: { domain: "Checkout" },
        orders: { domain: "Pedidos del plugin" },
      },
    },
  },
})

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nextProvider i18n={i18n as never}>{children}</I18nextProvider>
)

const shortcuts = () =>
  renderHook(() => useGlobalShortcuts(), { wrapper }).result.current

describe("useGlobalShortcuts", () => {
  it("lists a plugin page nested under a core page, by its translated label", () => {
    expect(shortcuts()).toContainEqual(
      expect.objectContaining({
        label: "Tarjetas de regalo",
        to: "/gift-cards",
        type: "pageShortcut",
      })
    )
  })

  it("lists a plugin page's child pages under their parent's name", () => {
    const list = shortcuts()
    expect(list).toContainEqual(
      expect.objectContaining({ label: "Finanzas", to: "/finances" })
    )
    expect(list).toContainEqual(
      expect.objectContaining({
        label: "Finanzas \u203a Transacciones",
        to: "/finances/transactions",
      })
    )
  })

  it("joins parent and child with a real chevron, not U+FFFD", () => {
    const labels = shortcuts().map((shortcut) => shortcut.label)
    expect(labels.join("")).not.toContain("\ufffd")
    expect(labels).toContain("Finanzas \u203a Transacciones")
  })

  it("keeps its own sources valid UTF-8", () => {
    for (const file of ["../hooks.tsx", "hooks.spec.tsx"]) {
      const bytes = readFileSync(path.resolve(__dirname, file))
      const decode = () =>
        new TextDecoder("utf-8", { fatal: true }).decode(bytes)
      expect(decode).not.toThrow()
    }
  })

  it("keeps a label with no namespace as written", () => {
    expect(shortcuts()).toContainEqual(
      expect.objectContaining({ label: "Tienda online", to: "/online-store" })
    )
  })

  it("lists plugin settings pages as settings", () => {
    expect(shortcuts()).toContainEqual(
      expect.objectContaining({
        label: "Checkout",
        to: "/settings/checkout",
        type: "settingShortcut",
      })
    )
  })

  it("lists every destination once", () => {
    const paths = shortcuts()
      .map((shortcut) => shortcut.to)
      .filter(Boolean)
    expect(paths.filter((to) => to === "/orders")).toHaveLength(1)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it("keeps the registry's entry when a plugin page repeats its path", () => {
    const orders = shortcuts().find((shortcut) => shortcut.to === "/orders")
    expect(orders?.label).not.toBe("Pedidos del plugin")
    expect(orders?.type).toBe("pageShortcut")
  })

  describe("with entries the plugin hides", () => {
    afterEach(() => {
      delete (globalThis as Record<string, unknown>).__paglyUseHiddenNav
    })

    it("leaves them out, children included, as the sidebars do", () => {
      ;(globalThis as Record<string, unknown>).__paglyUseHiddenNav = () =>
        new Set(["/finances", "/settings/checkout"])

      const paths = shortcuts().map((shortcut) => shortcut.to)
      expect(paths).not.toContain("/finances")
      expect(paths).not.toContain("/finances/transactions")
      expect(paths).not.toContain("/settings/checkout")
      expect(paths).toContain("/gift-cards")
    })
  })

  // Pagly-Core/pagly-app#252: Workflows is the platform's; the host refuses
  // it to a store's owner and staff.
  describe("Go to workflows", () => {
    afterEach(() => {
      platform.workflows = true
      platform.searchIndexes = true
    })

    it("is offered to a platform admin", () => {
      const paths = shortcuts().map((shortcut) => shortcut.to)
      expect(paths).toContain("/settings/workflows")
    })

    it("is not offered to a store's owner or staff", () => {
      platform.workflows = false
      platform.searchIndexes = false

      const paths = shortcuts().map((shortcut) => shortcut.to)
      expect(paths).not.toContain("/settings/workflows")
      expect(paths).toContain("/settings/store")
    })
  })
})
