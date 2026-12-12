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
    <div className="flex min-w-0 items-center gap-x-[14px]">
      <div
        aria-hidden
        className="border-ui-border-base flex size-10 shrink-0 items-center justify-center rounded-[5px] border bg-[#5371e926] text-[#5371e9]"
      >
        {icon}
      </div>
      <div className="flex min-w-0 flex-col">
        <Heading
          level="h2"
          className="text-ui-fg-base text-[16px] font-semibold leading-5"
        >
          {title}
        </Heading>
        {description && (
          <Text className="text-ui-fg-subtle text-[14px] leading-5">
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
    className="grid grid-cols-2 items-center gap-x-4 px-5 py-4"
  >
    <Text className="text-ui-fg-subtle text-[14px] leading-5">{label}</Text>
    <Text
      className="text-ui-fg-base flex min-w-0 items-center gap-x-2 break-words text-[14px] font-medium leading-5"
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

/** The brand-blue code badge of the default currency ("UYU"). */
export const CodeBadge = ({ children }: { children: ReactNode }) => (
  <span className="rounded-[5px] border border-[#acb1f1] bg-[#5371e926] px-1.5 text-[13px] font-semibold leading-5 text-[#5371e9]">
    {children}
  </span>
)

/** The Tienda card's tile icon: the store front (Figma "Ícono"). */
export const StoreTileIcon = () => (
  <svg width="20" height="15" viewBox="0 0 20 14.75" fill="none" aria-hidden>
    <mask id="pagly-store-tile-roof" fill="white">
      <path d="M3.42416 1.00772C3.78024 0.384572 4.44293 0 5.16065 0H14.8394C15.5571 0 16.2198 0.384572 16.5758 1.00772L18.2901 4.00772C19.052 5.34103 18.0893 7 16.5536 7H3.44636C1.91071 7 0.94798 5.34104 1.70987 4.00772L3.42416 1.00772Z" />
    </mask>
    <path
      d="M3.44636 7H16.5536C18.0893 7 19.052 5.34104 18.2901 4.00772L16.5758 1.00772C16.2198 0.384572 15.5571 0 14.8394 0H5.16065C4.44293 0 3.78024 0.384572 3.42416 1.00772L1.70987 4.00772C0.94798 5.34104 1.91071 7 3.44636 7Z"
      strokeWidth="3"
      stroke="currentColor"
      mask="url(#pagly-store-tile-roof)"
    />
    <path
      d="M4 7V13C4 13.5523 4.44772 14 5 14H11C11.5523 14 12 13.5523 12 13V7"
      strokeWidth="1.5"
      stroke="currentColor"
    />
    <path d="M16 7V14" strokeWidth="1.5" strokeLinecap="round" stroke="currentColor" />
    <path d="M12 11L4 11" strokeWidth="1.5" stroke="currentColor" />
  </svg>
)

/** The Monedas card's tile icon: a wallet (Iconly Light "Wallet"). */
export const WalletTileIcon = () => (
  <svg width="18" height="17" viewBox="0 0 15.8542 14.7543" fill="none" aria-hidden>
    <g strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor">
      <path d="M15.1042 9.29682H12.068C10.9531 9.29614 10.0495 8.3932 10.0488 7.27837C10.0488 6.16353 10.9531 5.2606 12.068 5.25991H15.1042" />
      <path d="M12.4114 7.23216H12.1777" />
      <path d="M4.68575 0.75H11.1683C13.3419 0.75 15.1041 2.51213 15.1041 4.68575V10.0685C15.1041 12.2421 13.3419 14.0043 11.1683 14.0043H4.68575C2.51213 14.0043 0.75 12.2421 0.75 10.0685V4.68575C0.75 2.51213 2.51213 0.75 4.68575 0.75Z" />
      <path d="M4.15171 4.15362H8.20092" />
    </g>
  </svg>
)
