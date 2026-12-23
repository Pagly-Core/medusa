import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { ArrowUturnLeft } from "@medusajs/icons"
import { clx, Input } from "@medusajs/ui"
import { ReactNode, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { useSearchIndexes } from "../../../hooks/api/search-indexes"
import { usePlatformPages } from "../../../hooks/api/tenants"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { usePermissions } from "../../../providers/permissions-provider"
import { useExtension } from "../../../providers/extension-provider"
import { LayoutComposer } from "../../layout-composer"
import { CUSTOMIZE_IDS } from "../../layout-composer/constants"
import { INavItem, NavItem } from "../nav-item"
import { useHiddenNav, withoutHidden } from "../../../lib/hidden-nav"
import { Shell } from "../shell"
import {
  SHELL_FRAME_HOVER,
  SHELL_ROW,
  SHELL_ROW_ICON,
  SHELL_ROW_TEXT,
  SHELL_SCROLL,
} from "../shell/frame"
import { SidebarCollapseButton } from "../sidebar-collapse-button"
import { UserMenu } from "../user-menu"
import {
  filterSettingsSections,
  groupSettingsRoutes,
  SETTINGS_SIDEBAR_SECTION_IDS,
  SettingsNavSection,
} from "./settings-nav-groups"

export const SettingsLayout = () => {
  return (
    <Shell>
      <SettingsSidebar />
    </Shell>
  )
}

/**
 * Every core settings page the admin can open. Where each one shows in the
 * sidebar is up to `SETTINGS_NAV_GROUPS`; the profile lives in the user menu.
 */
const useCoreSettingRoutes = (): INavItem[] => {
  const isTranslationsEnabled = useFeatureFlag("translation")
  const isRbacEnabled = useFeatureFlag("rbac")
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  const { hasPermission } = usePermissions()
  // Pagly: Workflows and Search indexes are the platform's. A store's owner
  // or staff is refused both, so neither shows and the indexes are never
  // asked for (Pagly-Core/pagly-app#252).
  const platformPages = usePlatformPages()
  // Pagly: asked once a session, with no retry and no refetch on every
  // Settings page.
  const { enabled: isSearchEnabled } = useSearchIndexes({
    enabled: platformPages.searchIndexes,
    retry: false,
    retryOnMount: false,
    staleTime: Infinity,
  })
  const showWorkflows = platformPages.workflows
  const showSearch = platformPages.searchIndexes && !!isSearchEnabled
  const { t } = useTranslation()

  const canReadRoles = isRbacEnabled && hasPermission("rbac_role:read")
  const canReadPolicies = isRbacEnabled && hasPermission("rbac_policy:read")

  return useMemo(
    () => [
      { label: t("store.domain"), to: "/settings/store" },
      ...(canReadRoles
        ? [{ label: t("roles.domain"), to: "/settings/roles" }]
        : []),
      ...(canReadPolicies
        ? [{ label: t("policies.domain"), to: "/settings/policies" }]
        : []),
      { label: t("regions.domain"), to: "/settings/regions" },
      { label: t("taxRegions.domain"), to: "/settings/tax-regions" },
      { label: t("salesChannels.domain"), to: "/settings/sales-channels" },
      { label: t("stockLocations.domain"), to: "/settings/locations" },
      ...(isViewConfigEnabled
        ? [
            {
              label: t("propertyLabels.domain", "Property Labels"),
              to: "/settings/property-labels",
            },
          ]
        : []),
      ...(isTranslationsEnabled
        ? [{ label: t("translations.domain"), to: "/settings/translations" }]
        : []),
      {
        label: t("apiKeyManagement.domain.publishable"),
        to: "/settings/publishable-api-keys",
      },
      {
        label: t("apiKeyManagement.domain.secret"),
        to: "/settings/secret-api-keys",
      },
      ...(showWorkflows
        ? [{ label: t("workflowExecutions.domain"), to: "/settings/workflows" }]
        : []),
      ...(showSearch
        ? [{ label: t("searchIndexes.domain"), to: "/settings/search" }]
        : []),
    ],
    [
      t,
      isTranslationsEnabled,
      isViewConfigEnabled,
      showWorkflows,
      showSearch,
      canReadRoles,
      canReadPolicies,
    ]
  )
}

/**
 * Ensure that the `from` prop is not another settings route, to avoid
 * the user getting stuck in a navigation loop.
 */
const getSafeFromValue = (from: string) => {
  if (from.startsWith("/settings")) {
    return "/orders"
  }

  return from
}

const toNavEntries = (items: INavItem[]) =>
  items.map((item) => (
    <LayoutComposer.Entry id={`settings-nav:${item.to}`} key={item.to}>
      <NavItem key={item.to} type="setting" {...item} />
    </LayoutComposer.Entry>
  ))

const sectionEntries = (sections: SettingsNavSection[], id: string) =>
  toNavEntries(sections.find((section) => section.id === id)?.items ?? [])

export const SettingsSidebar = () => {
  const { t } = useTranslation()
  const { getMenu } = useExtension()
  const { pathname } = useLocation()
  const [query, setQuery] = useState("")

  // Opening a result ends the search: the groups come back, current page lit.
  useEffect(() => {
    setQuery("")
  }, [pathname])

  const coreRoutes = useCoreSettingRoutes()
  // Pagly: the plugin leaves out the pages the store cannot use.
  const hidden = useHiddenNav()
  const allExtensionRoutes = getMenu("settingsExtensions")
  const extensionRoutes = useMemo(
    () => withoutHidden(allExtensionRoutes, hidden),
    [allExtensionRoutes, hidden]
  )

  const sections = useMemo(
    () =>
      groupSettingsRoutes(
        [...coreRoutes, ...extensionRoutes],
        t as (key: string) => string
      ),
    [coreRoutes, extensionRoutes, t]
  )
  const searching = query.trim().length > 0
  const matches = searching
    ? filterSettingsSections(sections, query, t as (key: string) => string)
    : []

  return (
    // Pagly: on the shell's navy frame like the main sidebar: the way back, the
    // search and the user's row stay put, and the pages scroll between them.
    // As wide as it is when whole, so it slides out of sight instead of wrapping.
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col lg:w-[200px] lg:flex-none">
      <div className="flex-none px-3 pb-2 lg:px-0">
        <Header />
        <div className="pt-2">
          <Input
            type="search"
            size="small"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("app.nav.settings.search")}
            aria-label={t("app.nav.settings.search")}
          />
        </div>
      </div>
      <div data-sidebar-scroll="" className={SHELL_SCROLL}>
        {searching ? (
          <div className="flex flex-col">
            {matches.map((item) => (
              <NavItem key={item.to} type="setting" {...item} />
            ))}
          </div>
        ) : (
          <LayoutComposer
            widgetsZonePrefix="settings.sidebar"
            preferredLayoutId={CORE_LAYOUT_IDS.SETTINGS_SIDEBAR}
            hasOutlet={false}
            disableWidgets
            customizeId={CUSTOMIZE_IDS.SETTINGS_SIDEBAR}
            controlSize="small"
            sections={
              Object.fromEntries(
                SETTINGS_SIDEBAR_SECTION_IDS.map((id) => [
                  id,
                  sectionEntries(sections, id),
                ])
              ) as Record<
                (typeof SETTINGS_SIDEBAR_SECTION_IDS)[number],
                ReactNode
              >
            }
          />
        )}
      </div>
      <div className="flex-none border-t border-white/10 pt-2 max-lg:mx-3 lg:border-0 lg:pt-0">
        <UserSection />
      </div>
    </aside>
  )
}

const Header = () => {
  const [from, setFrom] = useState("/orders")

  const { t } = useTranslation()
  const location = useLocation()

  useEffect(() => {
    if (location.state?.from) {
      setFrom(getSafeFromValue(location.state.from))
    }
  }, [location])

  // Pagly: the way back and the button that hides the sidebar, side by side.
  return (
    <div className="flex items-center gap-x-1 lg:h-[38px]">
      <Link
        to={from}
        replace
        className={clx(SHELL_ROW, SHELL_FRAME_HOVER, "min-w-0 flex-1")}
      >
        <span className={SHELL_ROW_ICON}>
          <ArrowUturnLeft />
        </span>
        <span className={SHELL_ROW_TEXT}>{t("app.nav.settings.header")}</span>
      </Link>
      <SidebarCollapseButton />
    </div>
  )
}

const UserSection = () => {
  return <UserMenu />
}
