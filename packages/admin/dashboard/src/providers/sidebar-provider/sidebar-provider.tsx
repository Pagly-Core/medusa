import { PropsWithChildren, useEffect, useState } from "react"
import { useLocation } from "react-router-dom"
import { SidebarContext } from "./sidebar-context"

/** Pagly: where this browser keeps that the main sidebar is collapsed. */
const COLLAPSED_KEY = "pagly_sidebar_collapsed"

// Read as the admin starts, so a collapsed sidebar never shows itself whole first.
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1"
  } catch {
    return false
  }
}

const keepCollapsed = (collapsed: boolean) => {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0")
  } catch {
    // A browser that keeps nothing: it is collapsed until the next load.
  }
}

const isSettings = (pathname: string) =>
  pathname === "/settings" || pathname.startsWith("/settings/")

/**
 * Pagly: the main sidebar collapses to a rail of icons and stays as it was
 * left. The settings sidebar is a list of names, so it has no rail: it opens
 * whole on every visit and hides whole.
 */
export const SidebarProvider = ({ children }: PropsWithChildren) => {
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [settingsHidden, setSettingsHidden] = useState(false)
  const [mobile, setMobile] = useState(false)

  const { pathname } = useLocation()
  const inSettings = isSettings(pathname)

  const toggle = (view: "desktop" | "mobile") => {
    if (view === "mobile") {
      setMobile(!mobile)
    } else if (inSettings) {
      setSettingsHidden(!settingsHidden)
    } else {
      setCollapsed(!collapsed)
      keepCollapsed(!collapsed)
    }
  }

  // close the mobile sidebar on route change
  // this is to prevent the sidebar from staying open
  // when navigating to a new page
  useEffect(() => {
    setMobile(false)
  }, [pathname])

  useEffect(() => {
    if (!inSettings) {
      setSettingsHidden(false)
    }
  }, [inSettings])

  return (
    <SidebarContext.Provider
      value={{
        desktop: inSettings ? !settingsHidden : !collapsed,
        rail: !inSettings && collapsed,
        mobile,
        toggle,
      }}
    >
      {children}
    </SidebarContext.Provider>
  )
}
