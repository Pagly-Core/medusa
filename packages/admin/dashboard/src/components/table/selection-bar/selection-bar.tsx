import { Checkbox, clx } from "@medusajs/ui"
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import type { ListBulkResource } from "../../../lib/list-bulk"

export type SelectionBarProps = {
  resource: ListBulkResource
  /** How many rows are ticked, on every page. */
  count: number
  /** How many the list's filters find. */
  total: number
  /** Whether every row was taken at once, rather than one by one. */
  all: boolean
  /** Whether the page's rows are ticked. */
  page: boolean | "indeterminate"
  onTogglePage: (value: boolean) => void
  /** Left out where the list cannot take them all, or does not know how many they are yet. */
  onSelectAll?: () => void
  onClear: () => void
  /** What can be done with them, on the right. */
  children?: ReactNode
}

/** Marks the checkbox of the headings, which the bar takes the place of. */
const SELECT_PAGE = "data-select-page"

/** Whether the keyboard was on the headings' checkbox as it left, for the bar that comes in its place. */
let handedOver = false

/** Moves the keyboard without moving the page. */
const quietly = (element: HTMLElement | null | undefined) =>
  element?.focus({ preventScroll: true })

/** The checkbox of the headings, which ticks the page (select-column.tsx). */
export const PageCheckbox = (props: ComponentProps<typeof Checkbox>) => {
  const checkbox = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const element = checkbox.current
    return () => {
      handedOver = !!element && element === document.activeElement
    }
  }, [])

  return <Checkbox ref={checkbox} {...{ [SELECT_PAGE]: "" }} {...props} />
}

const LINK =
  "txt-compact-small text-ui-fg-interactive hover:text-ui-fg-interactive-hover focus-visible:shadow-borders-focus rounded-sm outline-none"

/**
 * Pagly: the bar over a list with rows ticked. It stands where the column
 * headings do, says how many are ticked and offers every row the filters
 * find. On a phone the words keep to the left and wrap under each other.
 */
export const SelectionBar = ({
  resource,
  count,
  total,
  all,
  page,
  onTogglePage,
  onSelectAll,
  onClear,
  children,
}: SelectionBarProps) => {
  const { t, i18n } = useTranslation()
  // Spanish leaves a four-digit number bare unless told to always group.
  const format = (value: number) =>
    new Intl.NumberFormat(i18n.language, {
      useGrouping: "always",
    } as unknown as Intl.NumberFormatOptions).format(value)
  const complete = all && count === total
  // Ticked one by one, more than the filter finds are other rows: it can still take its own.
  const offered =
    !!onSelectAll &&
    total > 0 &&
    (all ? count < total : count !== total || page !== true)

  // The bar and the headings take each other's place, and its links go away
  // once pressed: a keyboard that was there goes to the checkbox both have. A
  // tap on an iPhone focuses nothing, and then nothing moves.
  const bar = useRef<HTMLDivElement>(null)
  const checkbox = useRef<HTMLButtonElement>(null)
  const link = useRef<HTMLButtonElement>(null)
  const pressed = useRef(false)
  useLayoutEffect(() => {
    if (handedOver) {
      quietly(checkbox.current)
    }
    handedOver = false
  }, [])
  useLayoutEffect(() => {
    if (pressed.current && document.activeElement === document.body) {
      quietly(checkbox.current)
    }
    pressed.current = false
  }, [offered])
  useLayoutEffect(() => {
    const element = bar.current
    return () => {
      if (element?.contains(document.activeElement)) {
        queueMicrotask(() =>
          quietly(document.querySelector<HTMLElement>(`[${SELECT_PAGE}]`))
        )
      }
    }
  }, [])

  return (
    <div
      ref={bar}
      role="region"
      aria-label={t("listSelection.region")}
      className="bg-ui-bg-highlight flex min-h-[53px] items-center gap-x-3 px-6 py-2"
    >
      <Checkbox
        ref={checkbox}
        checked={page}
        aria-label={t("listSelection.page")}
        onCheckedChange={(value) => onTogglePage(!!value)}
      />
      <div
        className={clx(
          "flex min-w-0 flex-1 flex-col items-start gap-x-4 gap-y-0.5",
          "sm:flex-row sm:flex-wrap sm:items-center"
        )}
      >
        <span
          aria-live="polite"
          className="txt-compact-small text-ui-fg-base tabular-nums"
        >
          {t(complete ? "listSelection.all" : "listSelection.count", {
            count,
            formatted: format(count),
          })}
        </span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
          {offered && (
            <button
              ref={link}
              type="button"
              className={LINK}
              onClick={() => {
                pressed.current = link.current === document.activeElement
                onSelectAll()
              }}
            >
              {t(`listSelection.selectAll.${resource}`, {
                count: total,
                formatted: format(total),
              })}
            </button>
          )}
          <button type="button" className={LINK} onClick={onClear}>
            {t("listSelection.clear")}
          </button>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-x-2">{children}</div>
    </div>
  )
}
