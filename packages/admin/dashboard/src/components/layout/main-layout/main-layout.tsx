import { SquaresPlus } from "@medusajs/icons"
import { clx, DropdownMenu, Kbd } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { useStore } from "../../../hooks/api/store"
import { useMyStores } from "../../../hooks/api/tenants"
import { PaglyLogo } from "../../common/pagly-logo"
import { PermissionGuard } from "../../common/permission-guard"
import { Skeleton } from "../../common/skeleton"
import { INavItem, NavItem } from "../../layout/nav-item"
import { Shell } from "../../layout/shell"
import {
  SHELL_FRAME_HOVER,
  SHELL_ARRIVES,
  SHELL_FRAME_OPEN,
  SHELL_HEADING,
  SHELL_QUIET,
  SHELL_RAIL_APPEARS,
  SHELL_RAIL_FADES,
  SHELL_RAIL_LEAVES,
  SHELL_SCROLL,
} from "../../layout/shell/frame"
import { NavSearch, NavSettings, NavUpDown } from "../nav-icons"
import { RailTooltip } from "../rail-tooltip"
import { SidebarCollapseButton } from "../sidebar-collapse-button"

import { useLocation } from "react-router-dom"
import { useExtension } from "../../../providers/extension-provider"
import { useSearch } from "../../../providers/search-provider"
import { searchShortcutLabel } from "../../../providers/search-provider/search-shortcut"
import { UserMenu } from "../user-menu"
import { useDocumentDirection } from "../../../hooks/use-document-direction"
import { useCoreRoutes } from "./core-routes"
import { useHiddenNav, withoutHidden } from "../../../lib/hidden-nav"
import { useSidebarStatus } from "../../../lib/sidebar-status"
import { groupNavEntries } from "./nav-groups"
import { StoreMenuContent } from "./store-menu"

/** The plugin's online store, whose row says whether the store is open. */
const ONLINE_STORE = "/online-store"

export const MainLayout = () => {
  return (
    <Shell>
      <MainSidebar />
    </Shell>
  )
}

// Pagly: the sidebar sits on the shell's navy frame. Its header, the search,
// Settings and the user's row stay put, and the list scrolls between them.
// `min-w-0` keeps what it holds from ever making it wider than its column.
const MainSidebar = () => {
  return (
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-none items-center justify-end gap-x-1 px-3 transition-[gap] duration-500 ease-in-out group-data-[desktop-sidebar=rail]/sidebar:gap-x-0 motion-reduce:transition-none lg:px-0">
        <PermissionGuard resource="store" operation="read">
          <Header />
        </PermissionGuard>
        {/* Outside the guard: everyone can collapse the sidebar. */}
        <div className="flex-none overflow-hidden transition-[width] duration-500 ease-in-out group-data-[desktop-sidebar=rail]/sidebar:w-0 motion-reduce:transition-none lg:w-7">
          <SidebarCollapseButton />
        </div>
      </div>
      <Searchbar />
      <SidebarRoutes />
      <div className="flex-none border-t border-white/10 px-0 pt-2 max-lg:mx-3 lg:border-0 lg:pt-0">
        <RailLine className="h-0 transition-[height] duration-500 ease-in-out group-data-[desktop-sidebar=rail]/sidebar:h-6 motion-reduce:transition-none" />
        <UtilitySection />
        <UserSection />
      </div>
    </aside>
  )
}

/** Pagly: the line that stands for a group's name between the rail's icons. */
const RailLine = ({ className }: { className?: string }) => (
  <div aria-hidden className={clx("relative hidden lg:block", className)}>
    <span
      data-rail-line=""
      className={clx(
        "absolute start-1 top-1/2 h-[0.75px] w-[22px] bg-white/10",
        SHELL_RAIL_APPEARS
      )}
    />
  </div>
)

const Header = () => {
  const { store, isPending, isError, error } = useStore()
  // Pagly: read the person's stores now, so the menu opens with its list
  // instead of growing under the pointer.
  useMyStores()
  const direction = useDocumentDirection()
  const name = store?.name
  const fallback = store?.name?.slice(0, 1).toUpperCase()

  const isLoaded = !isPending && !!store && !!name && !!fallback

  if (isError) {
    throw error
  }

  // Pagly: the Pagly logo where the store's initial was, then the store's name
  // alone, with nothing under it.
  return (
    <div className="min-w-0 flex-1">
      <DropdownMenu dir={direction}>
        <RailTooltip content={name}>
          <DropdownMenu.Trigger
            disabled={!isLoaded}
            className={clx(
              "flex h-[46px] w-full items-center gap-x-2.5 overflow-hidden rounded-xl px-1.5 outline-none [transition:background-color_.15s,box-shadow_.15s,padding_.5s_ease-in-out] group-data-[desktop-sidebar=rail]/sidebar:px-0 motion-reduce:transition-none lg:h-[38px] lg:gap-x-2 lg:rounded-md lg:pe-1 lg:ps-2.5",
              SHELL_FRAME_HOVER,
              SHELL_FRAME_OPEN,
              "focus-visible:shadow-borders-focus"
            )}
          >
            {/* Decorative: the store's name says what the button is. */}
            <PaglyLogo decorative />
            <div
              className={clx(
                "block min-w-0 flex-1 overflow-hidden text-start",
                SHELL_RAIL_FADES
              )}
            >
              {name ? (
                <span
                  className={clx(
                    SHELL_ARRIVES,
                    "block truncate text-[15px] font-medium leading-5 text-white lg:text-xs lg:leading-4 lg:text-white/90"
                  )}
                >
                  {store.name}
                </span>
              ) : (
                <Skeleton className="h-[9px] w-full max-w-[120px]" />
              )}
            </div>
            <span
              className={clx(
                "flex-none lg:text-white/50",
                SHELL_QUIET,
                SHELL_RAIL_FADES
              )}
            >
              <NavUpDown />
            </span>
          </DropdownMenu.Trigger>
        </RailTooltip>
        {isLoaded && (
          <DropdownMenu.Content className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[280px]">
            <StoreMenuContent storeName={name} />
          </DropdownMenu.Content>
        )}
      </DropdownMenu>
    </div>
  )
}

const Searchbar = () => {
  const { t } = useTranslation()
  const { toggleSearch } = useSearch()

  // Pagly: search reads as a pale field on the frame.
  return (
    <div className="flex-none px-4 pb-2.5 pt-3.5 lg:px-0 lg:pb-5 lg:pt-4">
      <RailTooltip content={t("app.search.label")}>
        <button
          onClick={toggleSearch}
          className={clx(
            "flex h-[42px] w-full items-center gap-x-3 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] px-3.5 outline-none [transition:border-color_.15s,box-shadow_.15s,padding_.5s_ease-in-out] group-data-[desktop-sidebar=rail]/sidebar:px-2 motion-reduce:transition-none lg:h-[30px] lg:gap-x-2.5 lg:rounded-md lg:border-white/20 lg:bg-white/10 lg:px-[9px]",
            "hover:border-white/30",
            "focus-visible:shadow-borders-focus"
          )}
        >
          <span
            className={clx(
              "flex size-[17px] flex-none transition-[width,height] duration-500 ease-in-out group-data-[desktop-sidebar=rail]/sidebar:size-3 motion-reduce:transition-none lg:size-3.5 lg:text-white/60 [&>svg]:size-full",
              SHELL_QUIET
            )}
          >
            <NavSearch />
          </span>
          <span
            className={clx(
              "min-w-0 flex-1 truncate text-start text-[14.5px] leading-5 lg:text-[11px] lg:leading-[18px] lg:text-white/80",
              SHELL_QUIET,
              SHELL_RAIL_FADES
            )}
          >
            {t("app.search.label")}
          </span>
          {/* A keyboard's shortcut, so a phone shows none. */}
          <Kbd
            className={clx(
              "hidden h-auto flex-none rounded-[3px] border-[0.5px] border-white/20 bg-transparent px-1 py-0.5 text-[8px] leading-[10px] text-white/60 lg:inline-flex",
              SHELL_RAIL_LEAVES
            )}
          >
            {searchShortcutLabel(navigator.platform)}
          </Kbd>
        </button>
      </RailTooltip>
    </div>
  )
}

/** Pagly: whether the store open now is published, once the host says so. */
const useIsStoreLive = () => {
  const { data } = useMyStores()

  return !!data?.tenants.find((store) => store.id === data.active_tenant_id)
    ?.published_at
}

/**
 * Pagly: every top-level page, core's and the plugin's, under the design's
 * groups (`NAV_GROUPS`). The order is the design's, so a layout saved while
 * the sidebar could be rearranged no longer applies here.
 */
export const SidebarRoutes = () => {
  const { t } = useTranslation()
  const coreRoutes = useCoreRoutes()

  const { getMenu } = useExtension()

  // Pagly: the plugin leaves out the entries the store cannot use.
  const hidden = useHiddenNav()
  const menuItems = withoutHidden(getMenu("coreExtensions"), hidden)

  menuItems.forEach((item) => {
    if (item.nested) {
      const route = coreRoutes.find((route) => route.to === item.nested)
      if (route) {
        route.items?.push(item)
      }
    }
  })

  const corePaths = new Set(coreRoutes.map((route) => route.to))
  // Pagly: a plugin page that is also a core route (Online Store) must not render again as an extension.
  const extensionItems = menuItems.filter(
    (item) => !item.nested && !corePaths.has(item.to)
  )
  const { nav } = useSidebarStatus()
  const isLive = useIsStoreLive()

  const entries: INavItem[] = [
    ...coreRoutes,
    ...extensionItems.map((item) => ({
      to: item.to,
      label: item.label,
      icon: item.icon ?? <SquaresPlus />,
      items: item.items,
      translationNs: item.translationNs,
      type: "extension" as const,
    })),
  ]

  return (
    <nav className={SHELL_SCROLL}>
      {groupNavEntries(entries).map((group) => (
        <div key={group.id} data-nav-group={group.id}>
          {group.label && (
            // Pagly: on the rail, a line in the name's place.
            <div className="relative transition-[height] duration-500 ease-in-out group-data-[desktop-sidebar=rail]/sidebar:h-6 motion-reduce:transition-none lg:h-8">
              <div
                data-nav-heading=""
                className={clx(
                  "truncate px-3 pb-[5px] pt-[15px] lg:px-2.5 lg:pb-1 lg:pt-3",
                  SHELL_HEADING,
                  SHELL_RAIL_FADES
                )}
              >
                {t(group.label as any)}
              </div>
              <RailLine className="inset-x-0 top-0 h-6 lg:absolute" />
            </div>
          )}
          {group.entries.map((entry) => (
            <div key={entry.to} data-nav-entry={entry.to}>
              <NavItem
                {...entry}
                status={nav?.[entry.to]}
                live={
                  entry.to === ONLINE_STORE && isLive
                    ? t("app.nav.main.published")
                    : undefined
                }
              />
            </div>
          ))}
        </div>
      ))}
    </nav>
  )
}

const UtilitySection = () => {
  const location = useLocation()
  const { t } = useTranslation()

  return (
    <NavItem
      label={t("app.nav.settings.header")}
      to="/settings"
      from={location.pathname}
      icon={<NavSettings />}
    />
  )
}

const UserSection = () => {
  return <UserMenu />
}
