import { ReactNode } from "react"

/**
 * Pagly: the search row every list has (user, 2026-12-26, over the blank left
 * side of the lists' toolbars: "Empty space that could be used for a better
 * search bar"). The search box takes all the room, the icon buttons (filter,
 * sort) follow it, and the filters in use go on a row of their own under it.
 * Both of the dashboard's tables draw it; the plugin's twin
 * (`@pagly/storefront` admin, components/common/list-toolbar.tsx) holds these
 * same classes, and both specs pin them.
 */
export const LIST_TOOLBAR_CLASSES = {
  root: "flex w-full items-center gap-2 px-6 py-4",
  search: "min-w-0 flex-1",
  chips: "flex flex-wrap items-center gap-2 px-6 py-2",
}

const C = LIST_TOOLBAR_CLASSES

type ListToolbarProps = {
  /** Tabs of a list that lives inside a card; a page's own go in its header. */
  lead?: ReactNode
  search?: ReactNode
  /** The icon buttons after the search box. */
  children?: ReactNode
}

export const ListToolbar = ({ lead, search, children }: ListToolbarProps) => (
  <div
    className={lead ? `${C.root} flex-wrap` : C.root}
    data-list-toolbar=""
  >
    {lead}
    {/* With tabs beside it, the box drops under them before it gets too small to type in. */}
    <div
      className={lead ? `${C.search} basis-40` : C.search}
      {...(search ? { "data-list-search": "" } : {})}
    >
      {search}
    </div>
    {children && (
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    )}
  </div>
)

/** The filters in use, under the search row. */
export const ListChips = ({ children }: { children: ReactNode }) => (
  <div className={C.chips} data-list-chips="">
    {children}
  </div>
)
