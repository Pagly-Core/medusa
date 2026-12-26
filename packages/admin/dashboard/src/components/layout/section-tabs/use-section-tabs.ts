import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"

import { findTab } from "./tab-groups"

/**
 * Pagly: the tabs of the current page's group (see `TAB_GROUPS`), for its
 * `PageHeader`, or nothing outside every group. Each tab goes to its own list
 * route, so a tab is a URL and the browser's back button walks the tabs.
 */
export const useSectionTabs = () => {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const found = findTab(pathname)

  if (!found) {
    return undefined
  }

  return {
    current: found.tab.to,
    items: found.group.tabs.map((tab) => ({
      label: t(tab.label as any) as string,
      to: tab.to,
    })),
  }
}
