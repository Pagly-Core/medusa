import { clx, IconButton } from "@medusajs/ui"
import { createContext, useContext } from "react"
import { useTranslation } from "react-i18next"

import { useSidebar } from "../../../providers/sidebar-provider"
import { NavCollapse } from "../nav-icons"
import { SHELL_QUIET, SHELL_RAIL_LEAVES } from "../shell/frame"

/**
 * Pagly: marks the button, so the shell can hand focus back to it when the
 * top bar's button shows the sidebar again.
 */
export const SIDEBAR_COLLAPSE_ATTRIBUTE = "data-sidebar-collapse"

/** Pagly: marks a part of a sidebar with links in it that the rail leaves out. */
export const RAIL_LEAVES_ATTRIBUTE = "data-rail-leaves"

/**
 * Pagly: where a sidebar is rendered: beside the page, or in the phone's
 * sheet. The button in its header puts away the one it stands in.
 */
export const SidebarPlacementContext = createContext<"desktop" | "mobile">(
  "desktop"
)
export const SidebarPlacementProvider = SidebarPlacementContext.Provider

/**
 * Pagly: puts the sidebar away from inside it. Beside the page it collapses
 * the desktop sidebar, and the top bar shows the button that opens it; in
 * the phone's sheet it closes the sheet, also in a window widened meanwhile.
 */
export const SidebarCollapseButton = () => {
  const { t } = useTranslation()
  const { toggle } = useSidebar()
  const placement = useContext(SidebarPlacementContext)
  const isDesktop = placement === "desktop"

  return (
    <IconButton
      size="small"
      variant="transparent"
      className={clx(
        "size-10 flex-none lg:size-7 lg:text-white/50",
        SHELL_QUIET,
        SHELL_RAIL_LEAVES,
        isDesktop && "hidden lg:flex"
      )}
      aria-label={t("app.nav.sidebar.hide")}
      onClick={() => toggle(placement)}
      {...(isDesktop ? { [SIDEBAR_COLLAPSE_ATTRIBUTE]: "" } : {})}
    >
      <span className="size-[17px] lg:size-3.5 rtl:rotate-180 [&>svg]:size-full">
        <NavCollapse />
      </span>
    </IconButton>
  )
}
