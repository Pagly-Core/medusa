import { PencilSquare } from "@medusajs/icons"
import { Heading, IconButton, Text, clx } from "@medusajs/ui"
import { ReactNode } from "react"
import ReactCountryFlag from "react-country-flag"
import { Link } from "react-router-dom"

/**
 * Pagly: the settings cards' grammar (Companion App Figma, Settings › Tienda
 * 9186:651). The header is an icon on a tinted tile, the title with one line
 * under it, then the card's pencil (named for screen readers) and its menu.
 */
export const SettingsCardHeader = ({
  icon,
  title,
  description,
  editTo,
  editLabel,
  actions,
}: {
  icon: ReactNode
  title: ReactNode
  description?: ReactNode
  editTo?: string
  editLabel?: string
  /** The card's menu, after the pencil. */
  actions?: ReactNode
}) => (
  <div className="flex items-center justify-between gap-x-4 p-5">
    <div className="flex min-w-0 items-center gap-x-[15px]">
      <div
        aria-hidden
        className="bg-ui-tag-blue-bg text-ui-tag-blue-icon flex size-10 shrink-0 items-center justify-center rounded-lg"
      >
        {icon}
      </div>
      <div className="flex min-w-0 flex-col">
        <Heading level="h2">{title}</Heading>
        {description && (
          <Text size="small" className="text-ui-fg-subtle">
            {description}
          </Text>
        )}
      </div>
    </div>
    <div className="flex shrink-0 items-center gap-x-1">
      {editTo && (
        <IconButton size="small" variant="transparent" asChild>
          <Link to={editTo} aria-label={editLabel} title={editLabel}>
            <PencilSquare />
          </Link>
        </IconButton>
      )}
      {actions}
    </div>
  </div>
)

/**
 * A settings row: the label on the left half, the value from the middle, as
 * the frame reads. `testId` names the row for specs (`row:<id>`).
 */
export const SettingsCardRow = ({
  label,
  testId,
  children,
}: {
  label: ReactNode
  testId?: string
  children?: ReactNode
}) => (
  <div
    data-testid={testId ? `row:${testId}` : undefined}
    className="grid grid-cols-2 items-center gap-x-4 px-5 py-[15px]"
  >
    <Text size="small" leading="compact" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text
      size="small"
      leading="compact"
      className="text-ui-fg-base flex min-w-0 items-center gap-x-2 break-words"
      asChild
    >
      <div>{children ?? "-"}</div>
    </Text>
  </div>
)

/** A country's flag at the size of a row's text. */
export const Flag = ({
  country,
  className,
}: {
  /** ISO 3166 alpha-2 ("uy"); EU for the euro. */
  country: string
  className?: string
}) => {
  const code = country.toUpperCase()
  return (
    <span
      aria-hidden
      data-flag={code}
      className={clx(
        "flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-sm",
        className
      )}
    >
      <ReactCountryFlag
        countryCode={code}
        svg
        style={{ width: "16px", height: "16px" }}
      />
    </span>
  )
}

/**
 * The country a currency's flag shows: the first two letters of its ISO 4217
 * code name the country (UYU → UY, ARS → AR, USD → US), EUR is the EU's, and
 * the X codes (gold, special drawing rights, regional francs) have none.
 */
export const currencyFlag = (code?: string | null): string | null => {
  const upper = (code ?? "").toUpperCase()
  if (!/^[A-Z]{3}$/.test(upper) || upper.startsWith("X")) {
    return null
  }
  return upper === "EUR" ? "EU" : upper.slice(0, 2)
}
