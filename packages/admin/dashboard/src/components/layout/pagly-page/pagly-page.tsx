import { clx } from "@medusajs/ui"
import { Fragment, PropsWithChildren, ReactNode } from "react"

import {
  AddressTabStrip,
  PAGE_HEADER_CLASSES,
  PageHeader,
  PageHeaderProps,
} from "./page-header"

/**
 * Pagly: the Companion App page shell for list pages: the page header, then
 * the cards 20px apart.
 */
export const PaglyListPage = ({
  children,
  ...header
}: PropsWithChildren<PageHeaderProps>) => (
  <div className={PAGE_HEADER_CLASSES.page} data-pagly-page="list">
    <PageHeader {...header} />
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
 * a tab also drops the page offset, so the list starts from the top. The same
 * strip as the page header's tabs, for a list that draws them in its card.
 */
export const SegmentedTabs = (props: {
  tabs: SegmentTab[]
  param: string
  prefix?: string
}) => (
  <AddressTabStrip
    tabs={{ items: props.tabs, param: props.param, prefix: props.prefix }}
  />
)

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
