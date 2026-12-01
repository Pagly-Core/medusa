import { clx } from "@medusajs/ui"
import { PropsWithChildren } from "react"

export type StatusTone = "green" | "amber" | "red" | "grey" | "blue"

/**
 * Pagly: the Companion App status badge, an 8px square dot on a 15% tint of
 * its colour, used for product, stock, payment and fulfillment states.
 */
const TONES: Record<StatusTone, { box: string; dot: string }> = {
  green: { box: "bg-[rgba(16,185,129,0.15)]", dot: "bg-[#10b981]" },
  amber: { box: "bg-[rgba(217,140,13,0.15)]", dot: "bg-[#d98c0d]" },
  red: { box: "bg-[rgba(189,32,32,0.15)]", dot: "bg-[#bd2020]" },
  grey: { box: "bg-ui-bg-subtle", dot: "bg-[rgba(48,48,48,0.6)]" },
  blue: { box: "bg-[rgba(83,113,233,0.15)]", dot: "bg-[#5371e9]" },
}

export const StatusBadge = ({
  tone,
  children,
  className,
  dot = true,
}: PropsWithChildren<{ tone: StatusTone; className?: string; dot?: boolean }>) => (
  <span
    data-tone={tone}
    className={clx(
      "txt-compact-xsmall dark:border-ui-border-base dark:text-ui-fg-base inline-flex h-5 w-fit items-center gap-x-[5px] whitespace-nowrap rounded border border-[#e4e4e4] px-[5px] text-[rgba(48,48,48,0.9)]",
      TONES[tone].box,
      className
    )}
  >
    {dot && (
      <span
        aria-hidden
        className={clx("size-2 shrink-0 rounded-[2px]", TONES[tone].dot)}
      />
    )}
    {children}
  </span>
)

/** A plain grey tag (sales channel, product type). */
export const TagBadge = ({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) => (
  <span
    className={clx(
      "txt-compact-xsmall dark:border-ui-border-base dark:bg-ui-bg-component dark:text-ui-fg-base inline-flex h-5 w-fit items-center whitespace-nowrap rounded border border-[#dddddd] bg-[#f4f4f4] px-[5px] text-[rgba(48,48,48,0.9)]",
      className
    )}
  >
    {children}
  </span>
)
