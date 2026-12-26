// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: a region is one row every store of its country shares, so the host
 * takes no change to one: not from a store (pagly-admin-app
 * `route-registry.ts`, `changeRefusal`), nor from a platform admin with none
 * open, who is told to open one. (With a store open, the payment providers
 * alone are theirs to set, over the API: it has no screen.) The page still
 * offered the edit, the countries, the metadata and Delete, and each of them
 * could only fail. A store reads the region here, with the payment providers
 * it can offer.
 */

vi.mock("../../../../lib/client", () => ({ sdk: {} }))

const who = vi.hoisted(() => ({
  data: undefined as
    | { is_platform_admin: boolean; active_tenant_id: string | null }
    | undefined,
}))

vi.mock("../../../../hooks/api/tenants", async (original) => {
  const real = await original<typeof import("../../../../hooks/api/tenants")>()
  return {
    ...real,
    usePlatformPages: () =>
      real.platformPagesOf(who.data && { tenants: [], ...who.data }),
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "es" },
  }),
}))

const uruguay = vi.hoisted(() => ({
  id: "reg_1",
  name: "Uruguay",
  currency_code: "uyu",
  automatic_taxes: true,
  metadata: null,
  countries: [
    { iso_2: "uy", iso_3: "ury", name: "URUGUAY", display_name: "Uruguay" },
  ],
  payment_providers: [{ id: "pp_system_default" }, { id: "pp_pagly_pagly" }],
}))

vi.mock("../../../../hooks/api/regions", () => ({
  regionsQueryKeys: { detail: () => [] },
  useRegion: () => ({ region: uruguay, isPending: false, isError: false }),
  useRegions: () => ({
    regions: [uruguay],
    count: 1,
    isPending: false,
    isLoading: false,
    isError: false,
  }),
  useUpdateRegion: () => ({ mutateAsync: vi.fn() }),
  useDeleteRegion: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("../../../../hooks/api/price-preferences", () => ({
  usePricePreferences: () => ({
    price_preferences: [],
    isPending: false,
    isError: false,
  }),
}))

vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))
vi.mock("../../../../components/layout-composer", async () => {
  const { MetadataSection } = await import(
    "../../../../components/common/metadata-section"
  )
  return {
    LayoutComposer: Object.assign(
      ({ sections }: { sections: { main: any } }) => <>{sections.main}</>,
      { Entry: ({ children }: { children: any }) => <>{children}</> }
    ),
    // The real one's metadata section, on unless the page turns it off.
    detailPageDefaultEntries: (
      data: object,
      { metadata = true }: { metadata?: boolean } = {}
    ) => metadata && <MetadataSection data={data} />,
  }
})

import en from "../../../../i18n/translations/en.json"
import es from "../../../../i18n/translations/es.json"
import { PaymentProvidersCell } from "../../../../components/table/table-cells/region/payment-providers-cell"
import {
  createRegionTableAdapter,
  useRegionTableAdapter,
} from "../../region-list/components/region-list-table/region-table-adapter"
import { RegionListTable } from "../../region-list/components/region-list-table"
import { RegionDetail } from "../region-detail"

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

Element.prototype.scroll = vi.fn() as typeof Element.prototype.scroll

const show = (path: string) =>
  render(
    <TooltipProvider>
      <RouterProvider
        router={createMemoryRouter(
          [
            { path: "/settings/regions", element: <RegionListTable /> },
            { path: "/settings/regions/:id", element: <RegionDetail /> },
          ],
          { initialEntries: [path] }
        )}
      />
    </TooltipProvider>
  )

/** What changes a region: the "…" menus, the ticks and the metadata link. */
const waysToChange = (container: HTMLElement) => ({
  menus: container.querySelectorAll('button[aria-haspopup="menu"]').length,
  ticks: screen.queryAllByRole("checkbox").length,
  metadata: container.querySelectorAll('a[href$="metadata/edit"]').length,
})

// The country table's own order menu is no way to change a region.
const NONE = { menus: 1, ticks: 0, metadata: 0 }

const STORE = { is_platform_admin: false, active_tenant_id: "tnt_1" }
const PLATFORM_IN_STORE = { is_platform_admin: true, active_tenant_id: "tnt_1" }
const PLATFORM = { is_platform_admin: true, active_tenant_id: null }

afterEach(() => {
  cleanup()
  who.data = undefined
})

describe("a region's page", () => {
  it.each([
    ["a store's owner or staff", STORE],
    ["a platform admin with a store open", PLATFORM_IN_STORE],
    ["a platform admin with no store open", PLATFORM],
    ["anyone before the host says who is signed in", undefined],
  ])("offers no change to %s", (_who, data) => {
    who.data = data
    const { container } = show("/settings/regions/reg_1")

    expect(screen.getAllByText("Uruguay").length).toBeGreaterThan(1)
    expect(waysToChange(container)).toEqual(NONE)
  })

  it.each([
    ["a store", STORE],
    ["a platform admin with a store open", PLATFORM_IN_STORE],
  ])("shows %s only the provider it offers, by its name", (_who, data) => {
    who.data = data
    const { container } = show("/settings/regions/reg_1")

    expect(screen.getByText("Pagly")).toBeTruthy()
    expect(container.textContent).not.toMatch(/system|default|\(pagly\)/i)
  })

  it("shows the platform every provider the region has", () => {
    who.data = PLATFORM
    show("/settings/regions/reg_1")

    expect(screen.getByText("System (DEFAULT), Pagly")).toBeTruthy()
  })

  it("keeps showing a store a provider that takes payments", () => {
    who.data = STORE
    uruguay.payment_providers.push({ id: "pp_stripe_byok" })
    show("/settings/regions/reg_1")
    uruguay.payment_providers.pop()

    expect(screen.getByText("Pagly, Stripe (BYOK)")).toBeTruthy()
  })
})

describe("the region's taxes", () => {
  it("answers yes or no, in words the menus already have", () => {
    who.data = STORE
    show("/settings/regions/reg_1")

    expect(screen.getByText("filters.radio.yes")).toBeTruthy()
    expect(screen.getByText("filters.radio.no")).toBeTruthy()
    expect([es, en].map(({ filters }) => filters.radio)).toMatchObject([
      { yes: "Sí", no: "No" },
      { yes: "Yes", no: "No" },
    ])
  })
})

describe("the regions list", () => {
  it.each([
    ["a store's owner or staff", STORE],
    ["a platform admin with a store open", PLATFORM_IN_STORE],
    ["a platform admin with no store open", PLATFORM],
    ["anyone before the host says who is signed in", undefined],
  ])("has no row menu for %s", (_who, data) => {
    who.data = data
    const { container } = show("/settings/regions")

    expect(screen.getAllByText("Uruguay").length).toBeGreaterThan(0)
    expect(container.querySelectorAll("tbody td")).toHaveLength(
      container.querySelectorAll("thead th").length
    )
    expect(container.querySelectorAll("tbody button")).toHaveLength(0)
  })

  it.each([
    ["a store", STORE],
    ["a platform admin with a store open", PLATFORM_IN_STORE],
  ])("shows %s only the provider it offers, by its name", (_who, data) => {
    who.data = data
    const { container } = show("/settings/regions")

    expect(screen.getByText("Pagly")).toBeTruthy()
    expect(container.textContent).not.toMatch(/system|default|\(pagly\)/i)
  })

  it("shows a dash where only the system provider is left", () => {
    who.data = STORE
    const { container } = render(
      <PaymentProvidersCell paymentProviders={[{ id: "pp_system_default" }] as any} />
    )

    expect(container.textContent).toBe("-")
  })

  it.each([
    ["a store's owner or staff", STORE],
    ["a platform admin with a store open", PLATFORM_IN_STORE],
    ["a platform admin with no store open", PLATFORM],
    ["anyone before the host says who is signed in", undefined],
  ])("has no row menu in the configurable list for %s", (_who, data) => {
    who.data = data

    expect(
      renderHook(() => useRegionTableAdapter()).result.current.renderRowActions
    ).toBeUndefined()
  })

  it("has a row menu there only for who can edit", () => {
    const t = ((key: string) => key) as any

    expect(
      createRegionTableAdapter({ t, canEdit: false }).renderRowActions
    ).toBeUndefined()
    expect(
      createRegionTableAdapter({ t, canEdit: true }).renderRowActions
    ).toBeTypeOf("function")
  })
})
