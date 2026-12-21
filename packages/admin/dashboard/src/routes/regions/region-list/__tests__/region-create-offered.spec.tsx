// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: the host refuses a new region to anyone acting in a store
 * (pagly-admin-app `route-registry.ts`, `createRefusal`): Pagly runs the
 * countries a store sells to. The list still offered Create, so the merchant
 * filled the whole form before learning it (Pagly-Core/pagly-admin-app#139,
 * F-254). Only a platform admin with no store open is offered it.
 */

vi.mock("../../../../lib/client", () => ({ sdk: {} }))

const who = vi.hoisted(() => ({
  data: undefined as
    | { is_platform_admin: boolean; active_tenant_id: string | null }
    | undefined,
  actions: [] as unknown[],
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../hooks/api/tenants", async (original) => {
  const real = await original<typeof import("../../../../hooks/api/tenants")>()
  return {
    ...real,
    usePlatformPages: () =>
      real.platformPagesOf(who.data && { tenants: [], ...who.data }),
  }
})

vi.mock("../../../../hooks/api/regions", () => ({
  useRegions: () => ({
    regions: [],
    count: 0,
    isPending: false,
    isError: false,
  }),
}))

vi.mock("../../../../hooks/table/columns/use-region-table-columns", () => ({
  useRegionTableColumns: () => [],
}))
vi.mock("../../../../hooks/table/filters/use-region-table-filters", () => ({
  useRegionTableFilters: () => [],
}))
vi.mock("../../../../hooks/table/query/use-region-table-query", () => ({
  useRegionTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("../../../../hooks/use-data-table", () => ({
  useDataTable: () => ({ table: {} }),
}))

// The empty list's own button.
vi.mock("../../../../components/table/data-table", () => ({
  _DataTable: ({ noRecords }: any) =>
    noRecords?.action ? (
      <a href={noRecords.action.to}>{noRecords.action.label}</a>
    ) : null,
}))

vi.mock("../../../../components/table/configurable-data-table", () => ({
  ConfigurableDataTable: ({ actions }: { actions?: unknown[] }) => {
    who.actions = actions ?? []
    return null
  },
}))
vi.mock("../components/region-list-table/region-table-adapter", () => ({
  useRegionTableAdapter: () => ({}),
}))

// The page draws its header over the composer, which shows its main section.
const flags = vi.hoisted(() => ({ viewConfigurations: false }))
vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => flags.viewConfigurations,
}))
vi.mock("../../../../components/layout-composer", () => ({
  LayoutComposer: Object.assign(
    ({ sections }: { sections: { main: any } }) => <>{sections.main}</>,
    { Entry: ({ children }: { children: any }) => <>{children}</> }
  ),
}))

import { platformPagesOf } from "../../../../hooks/api/tenants"
import { RegionListTable } from "../components/region-list-table"
import { ConfigurableRegionListTable } from "../components/region-list-table/configurable-region-list-table"
import { RegionList } from "../region-list"

const createLinks = () =>
  screen
    .queryAllByRole("link")
    .filter((link) => link.getAttribute("href")?.endsWith("/regions/create"))

const showList = () =>
  render(
    <MemoryRouter>
      <RegionListTable />
    </MemoryRouter>
  )

const showPage = () =>
  render(
    <MemoryRouter>
      <RegionList />
    </MemoryRouter>
  )

/** The page header's Create, by its place: inside the header's actions. */
const headerCreate = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-page-header-actions] a")].filter(
    (link) => link.getAttribute("href")?.endsWith("/regions/create")
  )

afterEach(() => {
  cleanup()
  who.data = undefined
  who.actions = []
  flags.viewConfigurations = false
})

describe("Create on Regions", () => {
  it("is offered only to a platform admin with no store open", () => {
    const pages = (data: {
      is_platform_admin: boolean
      active_tenant_id: string | null
    }) => platformPagesOf({ tenants: [], ...data }).regionCreate

    expect(pages({ is_platform_admin: true, active_tenant_id: null })).toBe(
      true
    )
    expect(pages({ is_platform_admin: true, active_tenant_id: "tnt_1" })).toBe(
      false
    )
    expect(pages({ is_platform_admin: false, active_tenant_id: "tnt_1" })).toBe(
      false
    )
    expect(platformPagesOf(undefined).regionCreate).toBe(false)
  })

  it("is not on a store's list, nor on its empty state", () => {
    who.data = { is_platform_admin: false, active_tenant_id: "tnt_1" }
    showList()

    expect(createLinks()).toEqual([])
  })

  it("is not offered before the host says who is signed in", () => {
    showList()

    expect(createLinks()).toEqual([])
  })

  it("is on the platform's list with no store open", () => {
    who.data = { is_platform_admin: true, active_tenant_id: null }
    showList()

    expect(createLinks().length).toBeGreaterThan(0)
  })

  it("is in the page header only for the platform with no store open", () => {
    who.data = { is_platform_admin: false, active_tenant_id: "tnt_1" }
    expect(headerCreate(showPage().container)).toEqual([])
    cleanup()

    who.data = undefined
    expect(headerCreate(showPage().container)).toEqual([])
    cleanup()

    who.data = { is_platform_admin: true, active_tenant_id: null }
    expect(headerCreate(showPage().container)).toHaveLength(1)
  })

  it("follows the same rule in the configurable list, from the page header", () => {
    flags.viewConfigurations = true

    who.data = { is_platform_admin: false, active_tenant_id: "tnt_1" }
    expect(headerCreate(showPage().container)).toEqual([])
    cleanup()

    who.data = { is_platform_admin: true, active_tenant_id: null }
    expect(headerCreate(showPage().container)).toHaveLength(1)
    cleanup()

    // The table itself offers nothing: the header does.
    render(<ConfigurableRegionListTable />)
    expect(who.actions).toEqual([])
  })
})
