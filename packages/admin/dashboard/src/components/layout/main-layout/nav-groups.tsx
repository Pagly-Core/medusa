import { ReactNode } from "react"

import {
  NavAgents,
  NavContent,
  NavCustomers,
  NavFinances,
  NavHome,
  NavInventory,
  NavOnlineStore,
  NavOrders,
  NavProducts,
  NavPromotions,
  NavReports,
} from "../nav-icons"

type NavPage = { to: string; icon: ReactNode }

type NavGroup = {
  id: string
  /** The heading's key; the first group has none. */
  label?: string
  pages: NavPage[]
}

/** The group that takes the plugin pages no group names. */
const OPEN_GROUP = "business"

/**
 * Pagly: the main sidebar's groups, their pages in order and each page's icon
 * (Companion App, Figma 9501-1717). Core's own pages and the plugin's stand
 * together, so a page is placed here by its route, whoever brings it.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "main",
    pages: [
      { to: "/", icon: <NavHome /> },
      { to: "/agents", icon: <NavAgents /> },
    ],
  },
  {
    id: "sales",
    label: "app.nav.groups.sales",
    pages: [
      { to: "/orders", icon: <NavOrders /> },
      { to: "/customers", icon: <NavCustomers /> },
      { to: "/promotions", icon: <NavPromotions /> },
    ],
  },
  {
    id: "store",
    label: "app.nav.groups.store",
    pages: [
      { to: "/products", icon: <NavProducts /> },
      { to: "/inventory", icon: <NavInventory /> },
      { to: "/content", icon: <NavContent /> },
    ],
  },
  {
    id: OPEN_GROUP,
    label: "app.nav.groups.business",
    pages: [
      { to: "/finances", icon: <NavFinances /> },
      { to: "/ui-views", icon: <NavReports /> },
    ],
  },
  {
    id: "channels",
    label: "app.nav.salesChannels",
    pages: [{ to: "/online-store", icon: <NavOnlineStore /> }],
  },
]

/**
 * Pagly: the entries under their groups, each with its group's icon. A page no
 * group names closes the business pages with the icon it came with, and a
 * group with no page is left out.
 */
export const groupNavEntries = <T extends { to: string; icon?: ReactNode }>(
  entries: T[],
  groups: NavGroup[] = NAV_GROUPS
): { id: string; label?: string; entries: T[] }[] => {
  const named = new Set(groups.flatMap((group) => group.pages.map((p) => p.to)))
  const others = entries.filter((entry) => !named.has(entry.to))

  return groups
    .map(({ id, label, pages }) => ({
      id,
      label,
      entries: [
        ...pages.flatMap(({ to, icon }) =>
          entries
            .filter((entry) => entry.to === to)
            .map((entry) => ({ ...entry, icon }))
        ),
        ...(id === OPEN_GROUP ? others : []),
      ],
    }))
    .filter((group) => group.entries.length > 0)
}
