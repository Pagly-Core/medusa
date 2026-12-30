import { ArrowLeft, Plus, TriangleDownMini } from "@medusajs/icons"
import { Button, clx, DropdownMenu, IconButton } from "@medusajs/ui"
import { Fragment, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"

import type { SegmentTab } from "./pagly-page"

/**
 * Pagly: the one page header of the admin (user, 2026-12-20: "a universal
 * header with optional tabs", then "an optional subtitle"). The plugin's twin
 * (`@pagly/storefront` admin, components/common/page-header.tsx) holds these
 * same classes, and both specs pin them, so the two pages look alike.
 *
 * The title is Medusa's own heading font, Inter at 500 (`font-sans
 * font-medium`, as `Heading` draws it). User, 2026-12-21: "keep the default
 * medusa font everywhere": the dashboard ships Inter only at 400 and 500, so
 * a heavier weight is a faked bold that reads as another font.
 */
export const PAGE_HEADER_CLASSES = {
  root: "flex flex-col gap-y-4",
  row: "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
  lead: "flex min-w-0 flex-auto items-center gap-x-3",
  titleRow: "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
  title:
    "text-ui-fg-base line-clamp-2 min-w-0 break-words font-sans text-[18px] font-medium leading-[26px]",
  subtitle: "txt-small text-ui-fg-subtle line-clamp-2 max-w-[640px]",
  facts: "txt-small text-ui-fg-subtle flex flex-wrap items-center gap-x-1.5",
  dot: "bg-ui-fg-muted size-0.5 rounded-full",
  actions: "flex flex-wrap items-center gap-2",
  tabs: "dark:bg-ui-bg-component flex w-fit max-w-full items-center gap-[3px] overflow-x-auto rounded-lg bg-[#f4f4f4] p-[3px]",
  tab: "txt-compact-small-plus flex h-[30px] shrink-0 items-center gap-x-[5px] whitespace-nowrap rounded-md px-2.5 outline-none transition-colors focus-visible:shadow-borders-focus",
  tabOn: "bg-ui-bg-base text-ui-fg-base shadow-borders-base",
  tabOff: "text-ui-fg-subtle hover:text-ui-fg-base",
  page: "flex flex-col gap-y-5",
}

const C = PAGE_HEADER_CLASSES

/** Tabs bound to one search param, as the list pages use them. */
export type AddressTabs = {
  items: SegmentTab[]
  param: string
  prefix?: string
}
/** Tabs the page holds in its own state. */
export type HeldTabs = {
  items: SegmentTab[]
  value: string
  onChange: (value: string) => void
}
/** Tabs that are pages of their own, as the pages that share one nav entry are. */
export type PageTabs = {
  items: { label: string; to: string }[]
  /** The `to` of the page being shown. */
  current: string
}
export type PageHeaderTabs = AddressTabs | HeldTabs | PageTabs

/**
 * The one thing the page is for ("Crear cliente"). The page says what it does
 * and the header draws it, so it is the same blue button with a plus on every
 * page and nobody picks a color again.
 */
export type PagePrimaryAction = {
  /** What it does and to what: "Crear cliente", never "Crear" alone. */
  label: string
  /** Instead of the plus, for a button that doesn't create; null for none. */
  icon?: ReactNode
} & (
  | { to: string; state?: unknown }
  | { onClick: () => void; isLoading?: boolean }
  /** Asks which, in a menu ("Producto", "Pack"). */
  | { options: { label: string; to: string }[] }
)

export type PageHeaderProps = {
  /** The page's name: its only h1. */
  title: ReactNode
  /** One short sentence under the title, grey, at most two lines. */
  subtitle?: ReactNode
  /** Short facts under the title, joined by a small dot ("Ayer, 20:44 · AI Test"). */
  facts?: ReactNode[]
  /** Status badges, right after the title. */
  badges?: ReactNode
  /** A detail page's way back: the list it came from. */
  back?: string
  /** What leads the title instead of a back link, such as a product's photo. */
  leading?: ReactNode
  /** The page's "…" menu, first of the actions. */
  menu?: ReactNode
  /** The page's other buttons, all white. Never a Save: that is the save bar's. */
  actions?: ReactNode
  /** The page's blue button, always last. False for someone who can't use it. */
  primary?: PagePrimaryAction | false | null
  /**
   * Small controls that go with the title, such as the arrows to the next
   * order: at its right on a phone, after the buttons from there up.
   */
  corner?: ReactNode
  /** Tabs under the title that switch what the page shows. */
  tabs?: PageHeaderTabs
}

export const PageHeader = ({
  title,
  subtitle,
  facts,
  badges,
  back,
  leading,
  menu,
  actions,
  primary,
  corner,
  tabs,
}: PageHeaderProps) => {
  const shown = facts?.filter(
    (fact) =>
      fact !== null && fact !== undefined && fact !== false && fact !== ""
  )

  return (
    <div className={C.root} data-page-header="">
      <div className={clx(C.row, corner && "relative")}>
        <div className={C.lead}>
          {back ? <BackLink to={back} /> : leading}
          <div className="flex min-w-0 flex-col gap-y-0.5">
            {/* On a phone the corner stands at the end of this row, as tall as it. */}
            <div
              className={clx(
                C.titleRow,
                corner && "max-sm:min-h-11 max-sm:content-start max-sm:pr-28"
              )}
            >
              {/* A long name wraps to two lines and the buttons drop below it; past
                  two lines the whole name stays on hover. */}
              <h1
                className={C.title}
                title={typeof title === "string" ? title : undefined}
              >
                {title}
              </h1>
              {badges && (
                <div
                  className={clx(
                    "flex shrink-0 items-center gap-x-1.5",
                    corner && "max-sm:shrink max-sm:flex-wrap max-sm:gap-y-1"
                  )}
                >
                  {badges}
                </div>
              )}
            </div>
            {subtitle && (
              <p className={C.subtitle} data-page-header-subtitle="">
                {subtitle}
              </p>
            )}
            {!!shown?.length && (
              <div className={C.facts} data-page-header-facts="">
                {shown.map((fact, index) => (
                  <Fragment key={index}>
                    {index > 0 && <span aria-hidden className={C.dot} />}
                    <span>{fact}</span>
                  </Fragment>
                ))}
              </div>
            )}
          </div>
        </div>
        {(menu || actions || primary || corner) && (
          <div className={C.actions} data-page-header-actions="">
            {menu}
            {actions}
            {primary && <PrimaryAction {...primary} />}
            {corner && (
              <div
                className="absolute right-0 top-0 sm:static"
                data-page-header-corner=""
              >
                {corner}
              </div>
            )}
          </div>
        )}
      </div>
      {tabs &&
        ("param" in tabs ? (
          <AddressTabStrip
            tabs={tabs}
            label={typeof title === "string" ? title : undefined}
          />
        ) : "current" in tabs ? (
          <PageTabStrip
            tabs={tabs}
            label={typeof title === "string" ? title : undefined}
          />
        ) : (
          <TabStrip
            items={tabs.items}
            value={tabs.value}
            onChange={tabs.onChange}
            label={typeof title === "string" ? title : undefined}
          />
        ))}
    </div>
  )
}

const PrimaryAction = ({ label, icon, ...action }: PagePrimaryAction) => {
  const content = (
    <>
      {icon === undefined ? <Plus /> : icon}
      {label}
    </>
  )

  if ("options" in action) {
    return (
      <DropdownMenu>
        <DropdownMenu.Trigger asChild>
          <Button size="small" variant="primary" type="button">
            {content}
            <TriangleDownMini />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          {action.options.map((option) => (
            <DropdownMenu.Item key={option.to} asChild>
              <Link to={option.to}>{option.label}</Link>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu>
    )
  }

  return "to" in action ? (
    <Button size="small" variant="primary" asChild>
      <Link to={action.to} state={action.state}>
        {content}
      </Link>
    </Button>
  ) : (
    <Button
      size="small"
      variant="primary"
      type="button"
      onClick={action.onClick}
      isLoading={action.isLoading}
    >
      {content}
    </Button>
  )
}

const BackLink = ({ to }: { to: string }) => {
  const { t } = useTranslation()
  return (
    <IconButton asChild className="shrink-0">
      <Link to={to} aria-label={t("actions.back")}>
        <ArrowLeft />
      </Link>
    </IconButton>
  )
}

export const AddressTabStrip = ({
  tabs,
  label,
}: {
  tabs: AddressTabs
  label?: string
}) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const { items, param, prefix } = tabs
  const key = prefix ? `${prefix}_${param}` : param
  const offsetKey = prefix ? `${prefix}_offset` : "offset"
  // A value no tab has (an old link) reads as the first tab.
  const asked = searchParams.get(key)
  const value = items.some((tab) => tab.value === asked)
    ? asked!
    : items[0]?.value

  const select = (next: string) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        if (next === items[0]?.value) params.delete(key)
        else params.set(key, next)
        params.delete(offsetKey)
        return params
      },
      { replace: true }
    )

  return (
    <TabStrip items={items} value={value} onChange={select} label={label} />
  )
}

/** The same pills as links: each tab is a page, so it opens in a browser tab too. */
const PageTabStrip = ({ tabs, label }: { tabs: PageTabs; label?: string }) => (
  <nav aria-label={label} className={C.tabs}>
    {tabs.items.map((tab) => {
      const active = tab.to === tabs.current
      return (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={active ? "page" : undefined}
          className={`${C.tab} ${active ? C.tabOn : C.tabOff}`}
        >
          {tab.label}
        </Link>
      )
    })}
  </nav>
)

/** The grey pills with their counts; one is always chosen. */
export const TabStrip = ({
  items,
  value,
  onChange,
  label,
}: {
  items: SegmentTab[]
  value: string
  onChange: (value: string) => void
  label?: string
}) => (
  <div role="tablist" aria-label={label} className={C.tabs}>
    {items.map((tab) => {
      const active = tab.value === value
      return (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => !active && onChange(tab.value)}
          className={`${C.tab} ${active ? C.tabOn : C.tabOff}`}
        >
          <span>{tab.label}</span>
          {tab.count !== undefined && (
            <span
              className={`txt-compact-small tabular-nums ${
                active ? "text-ui-fg-subtle" : "text-ui-fg-muted"
              }`}
            >
              {tab.count}
            </span>
          )}
        </button>
      )
    })}
  </div>
)
