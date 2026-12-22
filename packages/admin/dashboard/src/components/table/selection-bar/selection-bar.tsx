import { Checkbox, clx } from "@medusajs/ui"
import type { ReactNode } from "react"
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
  onSelectAll: () => void
  onClear: () => void
  /** What can be done with them, on the right. */
  children?: ReactNode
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

  return (
    <div
      role="region"
      aria-label={t("listSelection.region")}
      className="bg-ui-bg-highlight flex min-h-[53px] items-center gap-x-3 px-6 py-2"
    >
      <Checkbox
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
          {count < total && (
            <button type="button" className={LINK} onClick={onSelectAll}>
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
