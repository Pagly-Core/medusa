import { SidebarLeft, TriangleRightMini } from "@medusajs/icons"
import { IconButton, clx } from "@medusajs/ui"
import { AnimatePresence } from "motion/react"
import { Dialog as RadixDialog } from "radix-ui"
import {
  ComponentType,
  PropsWithChildren,
  ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import {
  Link,
  Outlet,
  UIMatch,
  useMatches,
  useNavigation,
} from "react-router-dom"

import { DocumentTitle } from "../../../hooks/use-document-title"
import { useSidebar } from "../../../providers/sidebar-provider"
import { ProgressBar } from "../../common/progress-bar"
import {
  LayoutCustomizerHostProvider,
  LayoutCustomizerSlot,
} from "../../../providers/customizer-host-provider/customizer-host-provider"
import { useSidebarStatus } from "../../../lib/sidebar-status"
import { Notifications } from "../notifications"
import { LayoutComposer } from "../../layout-composer"
import {
  CUSTOMIZE_IDS,
  LAYOUT_CONTROLS_LOCATION,
} from "../../layout-composer/constants"
import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import {
  SIDEBAR_COLLAPSE_ATTRIBUTE,
  SidebarPlacementProvider,
} from "../sidebar-collapse-button"
import { SHELL_FRAME_BG, SHELL_FRAME_TOKENS, SHELL_PHONE_BG } from "./frame"
import { breadcrumbLabel, type CrumbHandle } from "./breadcrumb-label"
import { StoreChangedNotice } from "./store-changed-notice"

/** Pagly: marks the desktop sidebar's container, for the focus handoff below. */
const DESKTOP_SIDEBAR_ATTRIBUTE = "data-desktop-sidebar"

/**
 * Pagly: whether focus is on nothing, on something no longer in the page, or
 * inside `hidden` (a container that was just hidden). The buttons that hide
 * and show the sidebar each disappear as they act, so focus moves on from them
 * only then, and never away from anything else the merchant is on.
 */
const isFocusLost = (hidden?: Element | null) => {
  const active = document.activeElement
  return (
    !active ||
    active === document.body ||
    !active.isConnected ||
    !!hidden?.contains(active)
  )
}

/**
 * Pagly: the global a plugin sets to a component that wraps every signed-in
 * page, which is how the Pagly assistant is there wherever the merchant goes.
 * Kept as a global so core takes no dependency on the plugin.
 */
const SHELL_ROOT_KEY = "__paglyAssistantRoot"

/**
 * Pagly: the plugin's wrapper when one is registered, and nothing otherwise.
 */
const PluginRoot = ({ children }: PropsWithChildren) => {
  const Root = (globalThis as Record<string, unknown>)[SHELL_ROOT_KEY] as
    | ComponentType<PropsWithChildren>
    | undefined

  return Root ? <Root>{children}</Root> : <>{children}</>
}

export const Shell = ({ children }: PropsWithChildren) => {
  const navigation = useNavigation()

  const loading = navigation.state === "loading"

  return (
    <>
      <DocumentTitle />
      {/* Pagly (F-32): another tab switched store; this one asks to reload. */}
      <StoreChangedNotice />
      <LayoutCustomizerHostProvider>
        {/* Pagly: isolate, so nothing in the shell with a z-index paints over a portaled drawer or modal overlay. */}
        {/* Pagly: the sidebar sits on a navy frame and the page on a sheet inset from the window. */}
        <div
          className={clx(
            "relative isolate flex h-screen flex-col items-start overflow-hidden lg:flex-row",
            SHELL_FRAME_BG
          )}
        >
          <NavigationBar loading={loading} />
          <div>
            <MobileSidebarContainer>{children}</MobileSidebarContainer>
            <DesktopSidebarContainer>{children}</DesktopSidebarContainer>
          </div>
          <div
            className={clx(
              "bg-ui-bg-subtle flex h-screen w-full min-w-0 flex-1 flex-col overflow-auto",
              "lg:border-ui-border-base lg:my-2 lg:me-2 lg:ms-2 lg:h-[calc(100vh-1rem)] lg:rounded-[10px] lg:border"
            )}
          >
            <Topbar />
            <main
              className={clx(
                "flex h-full w-full flex-col items-center overflow-y-auto transition-opacity delay-200 duration-200",
                {
                  "opacity-25": loading,
                }
              )}
            >
              <Gutter>
                {/* Pagly: the page, inside the plugin's root if it registered one. */}
                <PluginRoot>
                  <Outlet />
                </PluginRoot>
              </Gutter>
            </main>
          </div>
        </div>
      </LayoutCustomizerHostProvider>
    </>
  )
}

const NavigationBar = ({ loading }: { loading: boolean }) => {
  const [showBar, setShowBar] = useState(false)

  /**
   * If the loading state is true, we want to show the bar after a short delay.
   * The delay is used to prevent the bar from flashing on quick navigations.
   */
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>

    if (loading) {
      timeout = setTimeout(() => {
        setShowBar(true)
      }, 200)
    } else {
      setShowBar(false)
    }

    return () => {
      clearTimeout(timeout)
    }
  }, [loading])

  return (
    <div className="fixed inset-x-0 top-0 z-50 h-1">
      <AnimatePresence>{showBar ? <ProgressBar /> : null}</AnimatePresence>
    </div>
  )
}

const Gutter = ({ children }: PropsWithChildren) => {
  // Pagly: as tall as the room under the top bar, and taller with its page, so a page can stand in the middle of it.
  return (
    <div className="flex w-full max-w-[1600px] shrink-0 grow flex-col gap-y-2 p-3 lg:px-5">
      {children}
    </div>
  )
}

const Breadcrumbs = ({ className }: { className?: string }) => {
  const { t } = useTranslation()
  const matches = useMatches() as unknown as UIMatch<unknown, CrumbHandle>[]

  const crumbs = matches
    .map((match) => {
      // Pagly: a route without a breadcrumb shows its sidebar label.
      const label = breadcrumbLabel(match.handle, match, t)

      if (!label) {
        return null
      }

      return {
        label: label,
        path: match.pathname,
      }
    })
    .filter(Boolean) as { label: string | ReactNode; path: string }[]

  return (
    <ol
      className={clx(
        "text-ui-fg-muted txt-compact-small-plus flex select-none items-center",
        className
      )}
    >
      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1
        const isSingle = crumbs.length === 1

        return (
          <li key={index} className={clx("flex items-center")}>
            {!isLast ? (
              <Link
                className="transition-fg hover:text-ui-fg-subtle"
                to={crumb.path}
              >
                {crumb.label}
              </Link>
            ) : (
              <div>
                {!isSingle && <span className="block lg:hidden">...</span>}
                <span
                  key={index}
                  className={clx({
                    "hidden lg:block": !isSingle,
                  })}
                >
                  {crumb.label}
                </span>
              </div>
            )}
            {!isLast && (
              <span className="mx-2">
                <TriangleRightMini className="rtl:rotate-180" />
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * Pagly: the blue dot on the phone's button while a row of the closed sidebar
 * has something that cannot wait. The rows say what, once it is open.
 */
const SidebarWaits = () => {
  const { nav = {} } = useSidebarStatus()
  if (!Object.values(nav).some(({ count }) => count?.tone === "urgent")) {
    return null
  }
  return (
    <span
      aria-hidden
      data-waits=""
      className="bg-ui-bg-interactive absolute -end-0.5 -top-0.5 size-1.5 rounded-full"
    />
  )
}

// Pagly: the desktop sidebar hides itself from its own header, so the top bar
// offers the desktop button only while it is hidden, and takes the focus the
// sidebar's button had. The buttons go straight into the top bar's cell: an
// empty wrapper is still a flex item, and its gap pushed the breadcrumbs over.
const ToggleSidebar = () => {
  const { t } = useTranslation()
  const { desktop, toggle } = useSidebar()
  const showButton = useRef<HTMLButtonElement>(null)
  const wasShown = useRef(desktop)

  useEffect(() => {
    if (wasShown.current && !desktop) {
      const sidebar = document.querySelector(`[${DESKTOP_SIDEBAR_ATTRIBUTE}]`)
      if (isFocusLost(sidebar)) {
        showButton.current?.focus()
      }
    }
    wasShown.current = desktop
  }, [desktop])

  return (
    <>
      {!desktop && (
        <IconButton
          ref={showButton}
          className="hidden lg:flex"
          variant="transparent"
          onClick={() => toggle("desktop")}
          size="small"
          aria-label={t("app.nav.sidebar.show")}
        >
          <SidebarLeft className="text-ui-fg-muted rtl:rotate-180" />
        </IconButton>
      )}
      {/* Pagly: with an edge of its own, 34 points wide (Figma 9519-3743). */}
      <IconButton
        className="bg-ui-bg-base border-ui-border-base relative hidden size-[34px] overflow-visible flex-none rounded-[10px] border max-lg:flex"
        variant="transparent"
        onClick={() => toggle("mobile")}
        size="small"
        aria-label={t("app.nav.sidebar.show")}
      >
        <SidebarLeft className="text-ui-fg-subtle rtl:rotate-180" />
        <SidebarWaits />
      </IconButton>
    </>
  )
}

/**
 * Pagly: where a page puts its own controls in the top bar, by portal into
 * the element with this attribute: `start`, where the breadcrumbs give way to
 * whatever it holds, and `center`, between the two sides. Empty, neither
 * takes any room.
 */
export const TOPBAR_SLOT_ATTRIBUTE = "data-topbar-slot"

const Topbar = () => {
  return (
    <div className="grid w-full flex-none grid-cols-[1fr_auto_1fr] border-b px-4 py-2.5 lg:h-[55px] lg:px-5 lg:py-3">
      <div className="flex min-w-0 items-center gap-x-1.5 max-lg:gap-x-2">
        <ToggleSidebar />
        <div
          {...{ [TOPBAR_SLOT_ATTRIBUTE]: "start" }}
          className="peer flex min-w-0 items-center empty:hidden"
        />
        <Breadcrumbs className="peer-[:not(:empty)]:hidden" />
      </div>
      <div
        {...{ [TOPBAR_SLOT_ATTRIBUTE]: "center" }}
        className="flex min-w-0 items-center justify-center"
      />
      <div className="flex items-center justify-end gap-x-3">
        {/* Pagly: no button that organises the layout (the user, 2026-12-21). */}
        <LayoutCustomizerSlot location={LAYOUT_CONTROLS_LOCATION} />
        <LayoutComposer
          widgetsZonePrefix="topbar"
          preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_ROW}
          sections={{
            main: (
              <LayoutComposer.Entry id="Notifications">
                <Notifications />
              </LayoutComposer.Entry>
            ),
          }}
          hasOutlet={false}
          customizeId={CUSTOMIZE_IDS.TOPBAR}
          controlSize="xsmall"
        />
      </div>
    </div>
  )
}

const DesktopSidebarContainer = ({ children }: PropsWithChildren) => {
  const { desktop } = useSidebar()
  const container = useRef<HTMLDivElement>(null)
  const wasShown = useRef(desktop)

  // Pagly: shown again from the top bar, whose button then goes away, the
  // sidebar's own hide button takes the focus.
  useEffect(() => {
    if (!wasShown.current && desktop && isFocusLost()) {
      container.current
        ?.querySelector<HTMLElement>(`[${SIDEBAR_COLLAPSE_ATTRIBUTE}]`)
        ?.focus()
    }
    wasShown.current = desktop
  }, [desktop])

  return (
    <div
      ref={container}
      {...{ [DESKTOP_SIDEBAR_ATTRIBUTE]: "" }}
      // Pagly: 200px on the frame, 8px from the window, with no rule beside it.
      className={clx(
        "hidden h-screen w-[208px] py-2 ps-2",
        SHELL_FRAME_TOKENS,
        {
          "lg:flex": desktop,
        }
      )}
    >
      {children}
    </div>
  )
}

const MobileSidebarContainer = ({ children }: PropsWithChildren) => {
  const { t } = useTranslation()
  const { mobile, toggle } = useSidebar()

  return (
    <RadixDialog.Root open={mobile} onOpenChange={() => toggle("mobile")}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={clx(
            "bg-ui-bg-overlay fixed inset-0",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          )}
        />
        <RadixDialog.Content
          className={clx(
            // Pagly: flush on the window's left, at full height, with the page
            // still in sight beside it (Figma 9519-3743).
            SHELL_PHONE_BG,
            SHELL_FRAME_TOKENS,
            "shadow-elevation-modal fixed inset-y-0 start-0 flex w-[81vw] max-w-[316px] flex-col overflow-hidden rounded-e-3xl pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:slide-out-to-start-1/2 data-[state=open]:slide-in-from-start-1/2 duration-200"
          )}
        >
          <RadixDialog.Title className="sr-only">
            {t("app.nav.accessibility.title")}
          </RadixDialog.Title>
          <RadixDialog.Description className="sr-only">
            {t("app.nav.accessibility.description")}
          </RadixDialog.Description>
          {/* Pagly: the sidebar's own header button closes the sheet. */}
          <SidebarPlacementProvider value="mobile">
            {children}
          </SidebarPlacementProvider>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
