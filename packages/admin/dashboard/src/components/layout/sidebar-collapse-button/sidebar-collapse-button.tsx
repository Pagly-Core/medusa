import { clx, IconButton } from "@medusajs/ui"
import { createContext, useContext } from "react"
import { useTranslation } from "react-i18next"

import { useSidebar } from "../../../providers/sidebar-provider"
import { NavCollapse } from "../nav-icons"
import { SHELL_QUIET } from "../shell/frame"

/**
 * Pagly: marks the button, so the shell can hand focus back to it when the
 * top bar's button shows the sidebar again.
 */
export const SIDEBAR_COLLAPSE_ATTRIBUTE = "data-sidebar-collapse"

/**
 * Pagly: where a sidebar is rendered: beside the page, or in the phone's
 * sheet. The button in its header puts away the one it stands in.
 */
const SidebarPlacementContext = createContext<"desktop" | "mobile">("desktop")
export const SidebarPlacementProvider = SidebarPlacementContext.Provider

/**
 * Pagly: hides the sidebar from inside it. Beside the page it hides the
 * desktop sidebar, and the top bar shows the button that brings it back; in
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
