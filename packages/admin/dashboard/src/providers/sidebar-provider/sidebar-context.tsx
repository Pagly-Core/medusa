import { createContext } from "react"

type SidebarContextValue = {
  /** Whether the sidebar beside the page is whole. */
  desktop: boolean
  /**
   * Pagly: collapsed to a rail of icons. Neither whole nor a rail, it is out
   * of sight: the settings sidebar has no icons to leave.
   */
  rail: boolean
  mobile: boolean
  toggle: (view: "desktop" | "mobile") => void
}

export const SidebarContext = createContext<SidebarContextValue | null>(null)
