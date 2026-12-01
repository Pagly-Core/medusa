import { clx, Heading } from "@medusajs/ui"
import { Fragment, PropsWithChildren, ReactNode } from "react"
import { useSearchParams } from "react-router-dom"

/**
 * Pagly: the Companion App page shell for list pages. The title sits on the
 * page background with its facts under it and the actions on the right; the
 * cards follow 20px apart.
 */
export const PaglyListPage = ({
  title,
  facts,
  actions,
  children,
}: PropsWithChildren<{
  title: ReactNode
  facts?: ReactNode[]
  actions?: ReactNode
}>) => (
  <div className="flex flex-col gap-y-5" data-pagly-page="list">
    <div className="flex items-center justify-between gap-x-4">
      <div className="flex min-w-0 flex-col gap-y-0.5">
        <Heading level="h1" className="text-[18px] leading-[25px] font-medium">
          {title}
        </Heading>
        {!!facts?.length && <Facts facts={facts} />}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-x-2.5">{actions}</div>
      )}
    </div>
    {children}
  </div>
)

/** "2 productos · 16 variantes": facts joined by a small dot. */
export const Facts = ({
  facts,
  className,
}: {
  facts: ReactNode[]
  className?: string
}) => (
  <div
    className={clx(
      "txt-compact-small text-ui-fg-subtle flex flex-wrap items-center gap-x-1.5",
      className
    )}
  >
    {facts.filter(Boolean).map((fact, index) => (
      <Fragment key={index}>
        {index > 0 && (
          <span aria-hidden className="bg-ui-fg-muted size-0.5 rounded-full" />
        )}
        <span>{fact}</span>
      </Fragment>
    ))}
  </div>
)

export type SegmentTab = { value: string; label: string; count?: number }

/**
 * Segmented tabs bound to one search param: the first tab clears it. Choosing
 * a tab also drops the page offset, so the list starts from the top.
 */
export const SegmentedTabs = ({
  tabs,
  param,
  prefix,
}: {
  tabs: SegmentTab[]
  param: string
  prefix?: string
}) => {
  const [searchParams, setSearchParams] = useSearchParams()
  const key = prefix ? `${prefix}_${param}` : param
  const offsetKey = prefix ? `${prefix}_offset` : "offset"
  // A value no tab has (an old link) reads as the first tab.
  const asked = searchParams.get(key)
  const current = tabs.some((tab) => tab.value === asked)
    ? asked
    : tabs[0]?.value

  const select = (value: string) =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value === tabs[0]?.value) next.delete(key)
      else next.set(key, value)
      next.delete(offsetKey)
      return next
    })

  return (
    <div
      role="tablist"
      className="dark:bg-ui-bg-component flex w-fit max-w-full items-center gap-[3px] overflow-x-auto rounded-lg bg-[#f4f4f4] p-[3px]"
    >
      {tabs.map((tab) => {
        const active = tab.value === current
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => select(tab.value)}
            className={clx(
              "txt-compact-small-plus flex h-[30px] shrink-0 items-center gap-x-[5px] whitespace-nowrap rounded-md px-2.5 transition-colors",
              active
                ? "bg-ui-bg-base text-ui-fg-base"
                : "text-ui-fg-subtle hover:text-ui-fg-base"
            )}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={clx(
                  "txt-compact-small tabular-nums",
                  active ? "text-ui-fg-subtle" : "text-ui-fg-muted"
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export type StatCard = {
  label: string
  value: ReactNode
  hint?: ReactNode
  dot?: "amber" | "red"
}

const DOTS = { amber: "bg-[#d98c0d]", red: "bg-[#bd2020]" }

/** The row of figures over a list (Inventario, Pedidos). */
export const StatCards = ({ cards }: { cards: StatCard[] }) => (
  <div
    className={clx(
      "grid grid-cols-2 gap-[15px]",
      cards.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"
    )}
  >
    {cards.map((card) => (
      <div
        key={card.label}
        className="bg-ui-bg-base shadow-elevation-card-rest flex flex-col gap-y-1 rounded-[10px] px-5 py-[18px]"
      >
        <div className="txt-small-plus text-ui-fg-subtle flex items-center gap-x-1.5">
          {card.dot && (
            <span
              aria-hidden
              className={clx("size-1.5 rounded-full", DOTS[card.dot])}
            />
          )}
          {card.label}
        </div>
        <div className="text-ui-fg-base text-[20px] leading-[30px] font-semibold tabular-nums">
          {card.value}
        </div>
        {card.hint && (
          <div className="txt-compact-xsmall text-ui-fg-subtle">{card.hint}</div>
        )}
      </div>
    ))}
  </div>
)
