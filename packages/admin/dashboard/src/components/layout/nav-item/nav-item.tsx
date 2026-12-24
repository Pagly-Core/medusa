import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { ChevronDownMini, DotsSix, Eye, EyeSlash } from "@medusajs/icons"
import { IconButton, clx } from "@medusajs/ui"
import { Collapsible as RadixCollapsible } from "radix-ui"
import {
  ComponentType,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { Link, NavLink, To, useLocation } from "react-router-dom"
import { useLayoutEdit } from "../../../hooks/use-layout-edit"
import type { NavStatus } from "../../../lib/sidebar-status"
import { useSidebar } from "../../../providers/sidebar-provider"
import { RailTooltip } from "../rail-tooltip"
import {
  RAIL_LEAVES_ATTRIBUTE,
  SidebarPlacementContext,
} from "../sidebar-collapse-button"
import {
  SHELL_FRAME_HOVER,
  SHELL_RAIL_FADES,
  SHELL_ROW,
  SHELL_ROW_ICON,
  SHELL_ROW_TEXT,
} from "../shell/frame"
import { getActivePaths } from "../section-tabs/tab-groups"
import { NavLiveMark, NavRailMark, NavStatusMark } from "./nav-status"

type ItemType = "core" | "extension" | "setting"

type NestedItemProps = {
  label: string
  to: string
  translationNs?: string
}

export type INavItem = {
  icon?: ReactNode
  label: string
  to: string
  items?: NestedItemProps[]
  type?: ItemType
  from?: string
  nested?: string
  translationNs?: string
  /** Pagly: what stands at the row's end (see `useSidebarStatus`). */
  status?: NavStatus
  /** Pagly: says the page is live, with a green dot after its name. */
  live?: string
}

// Pagly: rows on the sidebar's navy frame (`SHELL_ROW`). Hover is one step
// lighter, and the current page is a pill in the brand's blue, kept on hover.
const BASE_NAV_LINK_CLASSES = `${SHELL_ROW} ${SHELL_FRAME_HOVER}`
const ACTIVE_NAV_LINK_CLASSES =
  "bg-[#5371E9] text-white hover:bg-[#5371E9] lg:text-white [&_[data-nav-icon]]:text-white"
// A nested page starts where its parent's name does.
const NESTED_NAV_LINK_CLASSES =
  "h-10 rounded-lg ps-[42px] text-[#8F95AD] lg:h-7 lg:ps-[34px] lg:text-white/60"
// Pagly: a settings entry has no icon, so its nested pages indent from the
// entry's 10px start. The setting padding used to win and set them flush.
const NESTED_SETTING_NAV_LINK_CLASSES = "ps-7 lg:ps-6"

/**
 * Pagly: the global a plugin sets to the quick actions it shows on a nav item
 * while it is hovered, keyed by the item's route. Kept as a global so core
 * takes no dependency on the plugin.
 */
const NAV_ACTIONS_KEY = "__paglyNavActions"

const getNavActions = (to: string) =>
  (
    (globalThis as Record<string, unknown>)[NAV_ACTIONS_KEY] as
      | Record<string, ComponentType>
      | undefined
  )?.[to]

// Prefix match that respects path-segment boundaries, so that a route like
// "/inventory-sources" is not considered a match for "/inventory". This keeps
// nested-route highlighting (e.g. "/inventory/123") while avoiding false
// positives for sibling routes that merely share a string prefix.
const isPathActive = (pathname: string, to: string) => {
  return pathname === to || pathname.startsWith(to + "/")
}

// Pagly: an entry that stands for a tab group (see `TAB_GROUPS`) is active on
// every tab of the group.
const isEntryActive = (pathname: string, to: string) =>
  getActivePaths(to).some((p) => isPathActive(pathname, p))

const getIsOpen = (
  to: string,
  items: NestedItemProps[] | undefined,
  pathname: string
) => {
  return [to, ...(items?.map((i) => i.to) ?? [])].some((p) =>
    isEntryActive(pathname, p)
  )
}

type SubItemLinkProps = {
  item: NestedItemProps
  isSetting: boolean
  navLinkClassNames: (props: {
    to: string
    isActive: boolean
    isNested?: boolean
    isSetting?: boolean
  }) => string
  getLinkTarget: (target: string) => To
}

const SubItemLink = ({
  item,
  isSetting,
  navLinkClassNames,
  getLinkTarget,
}: SubItemLinkProps) => {
  const { t } = useTranslation(item.translationNs as any)
  const itemLabel: string = item.translationNs ? t(item.label) : item.label

  return (
    <div className="w-full">
      <NavLink
        to={getLinkTarget(item.to)}
        end
        className={({ isActive }) => {
          return clx(
            navLinkClassNames({
              to: item.to,
              isActive,
              isSetting,
              isNested: true,
            })
          )
        }}
      >
        <span className={SHELL_ROW_TEXT}>{itemLabel}</span>
      </NavLink>
    </div>
  )
}

const NavItemSubItem = (props: SubItemLinkProps) => {
  return (
    <li className="flex items-center">
      <SubItemLink {...props} />
    </li>
  )
}

const SortableSubItem = ({
  id,
  hidden,
  onToggleHidden,
  ...props
}: SubItemLinkProps & {
  id: string
  hidden: boolean
  onToggleHidden: () => void
}) => {
  const { t } = useTranslation()
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  }

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={clx("flex items-center gap-x-1", isDragging && "opacity-50")}
    >
      <button
        type="button"
        className="text-ui-fg-muted cursor-grab touch-none rounded p-0.5 focus:outline-none [&>svg]:h-3.5 [&>svg]:w-3.5"
        {...attributes}
        {...listeners}
        aria-label={t("layout.dragToReorder")}
      >
        <DotsSix />
      </button>
      <IconButton
        size="2xsmall"
        variant="transparent"
        onClick={onToggleHidden}
        aria-label={hidden ? t("actions.show") : t("actions.hide")}
        className="h-3.5 w-3.5 p-0.5"
      >
        {hidden ? <EyeSlash /> : <Eye />}
      </IconButton>
      <div className={clx("min-w-0 flex-1", hidden && "opacity-30 grayscale")}>
        <SubItemLink {...props} />
      </div>
    </li>
  )
}

/**
 * Renders a route's nested children, applying the saved order. In layout edit
 * mode they become a self-contained vertical sortable (its own `DndContext`, so
 * it doesn't interfere with the composer's entry-level drag), scoped to this
 * route — child ids embed the parent path, so moves never cross routes.
 */
const NavSubItems = ({
  parentTo,
  items,
  isSetting,
  navLinkClassNames,
  getLinkTarget,
}: {
  parentTo: string
  items: NestedItemProps[]
  isSetting: boolean
  navLinkClassNames: SubItemLinkProps["navLinkClassNames"]
  getLinkTarget: SubItemLinkProps["getLinkTarget"]
}) => {
  const { editMode, orderChildren, setChildrenOrder, isHidden, toggleHidden } =
    useLayoutEdit()
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  )
  const childId = useCallback(
    (to: string) => `nav-child:${parentTo}:${to}`,
    [parentTo]
  )

  const ordered = orderChildren(items, (it) => childId(it.to))
  const shared = { isSetting, navLinkClassNames, getLinkTarget }

  if (!editMode) {
    return (
      <>
        {ordered
          .filter((item) => !isHidden(childId(item.to)))
          .map((item) => (
            <NavItemSubItem key={item.to} item={item} {...shared} />
          ))}
      </>
    )
  }

  const ids = ordered.map((it) => childId(it.to))

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) {
      return
    }
    const oldIndex = ids.indexOf(active.id as string)
    const newIndex = ids.indexOf(over.id as string)
    if (oldIndex < 0 || newIndex < 0) {
      return
    }
    setChildrenOrder(arrayMove(ids, oldIndex, newIndex))
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {ordered.map((item) => (
          <SortableSubItem
            key={item.to}
            id={childId(item.to)}
            item={item}
            hidden={isHidden(childId(item.to))}
            onToggleHidden={() => toggleHidden(childId(item.to))}
            {...shared}
          />
        ))}
      </SortableContext>
    </DndContext>
  )
}

export const NavItem = ({
  icon,
  label,
  to,
  items,
  type = "core",
  from,
  translationNs,
  status,
  live,
}: INavItem) => {
  const { t } = useTranslation(translationNs as any)
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(getIsOpen(to, items, pathname))
  // While the layout is being edited, force the nested list open so every
  // route's children are visible and reorderable, not just the active route's.
  const { editMode } = useLayoutEdit()

  // Use translation if translationNs is provided, otherwise use label as-is
  const displayLabel: string = translationNs ? t(label) : label

  useEffect(() => {
    setOpen(getIsOpen(to, items, pathname))
  }, [pathname, to, items])

  // Pagly: while one of its nested items is active, the parent is not, except
  // on the rail, which shows the parent alone.
  const { rail } = useSidebar()
  const placement = useContext(SidebarPlacementContext)
  const isRail = !!rail && placement === "desktop"
  const isNestedOpen = !!items?.some((item) => isEntryActive(pathname, item.to))

  const navLinkClassNames = useCallback(
    ({
      to: linkTo,
      isActive,
      isNested = false,
      isSetting = false,
    }: {
      to: string
      isActive: boolean
      isNested?: boolean
      isSetting?: boolean
    }) => {
      // Pagly: a nested item stays active on its own detail routes
      // (e.g. "/content/metaobjects/123" keeps "Metaobjects" active) for
      // extensions too, whose NavLinks match exactly.
      if (["core", "setting"].includes(type) || isNested) {
        isActive = isEntryActive(pathname, linkTo)
      }

      if (linkTo === to && isNestedOpen) {
        isActive = isRail && !isNested
      }

      return clx(BASE_NAV_LINK_CLASSES, {
        [NESTED_NAV_LINK_CLASSES]: isNested,
        [ACTIVE_NAV_LINK_CLASSES]: isActive && !editMode,
        [NESTED_SETTING_NAV_LINK_CLASSES]: isSetting && isNested,
      })
    },
    [type, pathname, editMode, to, isNestedOpen, isRail]
  )

  const getLinkTarget = useCallback(
    (target: string) => {
      if (pathname === target && search) {
        return { pathname: target, search }
      }

      return target
    },
    [pathname, search]
  )

  const isSetting = type === "setting"
  const NavActions = editMode ? undefined : getNavActions(to)
  // Pagly: the row itself is the current page, not one nested under it.
  const isCurrent =
    !editMode && (isNestedOpen ? isRail : isEntryActive(pathname, to))
  const name = (
    <span className={clx(SHELL_ROW_TEXT, SHELL_RAIL_FADES)}>
      {displayLabel}
    </span>
  )

  return (
    <div>
      <div className="group/nav-item relative">
        <RailTooltip content={displayLabel}>
          <Link
            to={getLinkTarget(to)}
            aria-current={isCurrent ? "page" : undefined}
            state={
              from
                ? {
                    from,
                  }
                : undefined
            }
            className={clx(
              navLinkClassNames({ isActive: isCurrent, isSetting, to }),
              { "max-lg:hidden": !!items?.length }
            )}
          >
            <Icon icon={icon} type={type} />
            {name}
            {live && (
              <span className={clx("flex flex-none", SHELL_RAIL_FADES)}>
                <NavLiveMark label={live} />
              </span>
            )}
            {/* Pagly: at the row's end, giving way to the quick actions. */}
            <span
              className={clx(
                "ms-auto flex flex-none items-center",
                SHELL_RAIL_FADES,
                {
                  "group-focus-within/nav-item:invisible group-hover/nav-item:invisible":
                    !!NavActions,
                }
              )}
            >
              <NavStatusMark status={status} isActive={isCurrent} />
            </span>
            <NavRailMark status={status} live={live} isActive={isCurrent} />
          </Link>
        </RailTooltip>
        {/* Pagly: a plugin's quick actions, clickable only while shown. */}
        {NavActions && (
          <div
            className={clx(
              "pointer-events-none absolute inset-y-0 right-1 flex items-center opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover/nav-item:pointer-events-auto group-hover/nav-item:opacity-100",
              { "max-lg:hidden": !!items?.length },
              // The rail has room for the icon alone.
              "group-data-[desktop-sidebar=rail]/sidebar:hidden"
            )}
          >
            <NavActions />
          </div>
        )}
      </div>
      {items && items.length > 0 && (
        <RadixCollapsible.Root open={editMode || open} onOpenChange={setOpen}>
          {/* Pagly: on a phone the row folds its pages, and its chevron says so. */}
          <RadixCollapsible.Trigger
            className={clx(BASE_NAV_LINK_CLASSES, "group/fold lg:hidden")}
          >
            <Icon icon={icon} type={type} />
            {name}
            {live && <NavLiveMark label={live} />}
            <span className="ms-auto flex flex-none items-center gap-x-2">
              <NavStatusMark status={status} />
              <ChevronDownMini
                data-nav-chevron=""
                className="text-[#8F95AD] transition-transform group-data-[state=open]/fold:rotate-180"
              />
            </span>
          </RadixCollapsible.Trigger>
          <RadixCollapsible.Content>
            {/* Pagly: they fold as the sidebar becomes a rail, and unfold with
            it. Not on Radix's own element, which it keeps from any transition
            when it mounts open. */}
            <div
              {...{ [RAIL_LEAVES_ATTRIBUTE]: "" }}
              className={clx(
                "grid grid-rows-[1fr] transition-[grid-template-rows,opacity,visibility] duration-500 ease-in-out motion-reduce:transition-none",
                "group-data-[desktop-sidebar=rail]/sidebar:invisible group-data-[desktop-sidebar=rail]/sidebar:grid-rows-[0fr] group-data-[desktop-sidebar=rail]/sidebar:opacity-0"
              )}
            >
              <div className="-mx-1 flex min-h-0 flex-col overflow-hidden px-1">
                <ul className="flex flex-col">
                  <li className="flex w-full items-center gap-x-1 lg:hidden">
                    <div className="w-full">
                      <NavLink
                        to={getLinkTarget(to)}
                        end
                        className={({ isActive }) => {
                          return clx(
                            navLinkClassNames({
                              to,
                              isActive,
                              isSetting,
                              isNested: true,
                            })
                          )
                        }}
                      >
                        {name}
                      </NavLink>
                    </div>
                  </li>
                  <NavSubItems
                    parentTo={to}
                    items={items}
                    isSetting={isSetting}
                    navLinkClassNames={navLinkClassNames}
                    getLinkTarget={getLinkTarget}
                  />
                </ul>
              </div>
            </div>
          </RadixCollapsible.Content>
        </RadixCollapsible.Root>
      )}
    </div>
  )
}

/** Pagly: a settings row has no icon; the others' are the row's size and colour. */
const Icon = ({ icon, type }: { icon?: ReactNode; type: ItemType }) =>
  icon && type !== "setting" ? (
    <span data-nav-icon="" className={SHELL_ROW_ICON}>
      {icon}
    </span>
  ) : null
