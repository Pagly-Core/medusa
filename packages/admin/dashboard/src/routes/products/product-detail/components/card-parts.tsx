import { PencilSquare } from "@medusajs/icons"
import { Heading, IconButton, Text, clx } from "@medusajs/ui"
import { ReactNode } from "react"
import { Link } from "react-router-dom"

/**
 * Pagly: the product page's card grammar (Companion App Figma). A card's edit
 * is a pencil in its header, named for screen readers; a row is a label (with
 * an optional hint under it), its value on the right, and maybe a control (a
 * switch, a named button) after the value.
 */
export const CardHeading = ({
  title,
  editTo,
  editLabel,
  tools,
  extra,
}: {
  title: ReactNode
  editTo?: string
  editLabel?: string
  tools?: ReactNode
  /** Facts or controls next to the title ("15 variantes · 361 en stock"). */
  extra?: ReactNode
}) => (
  <div className="flex items-center justify-between gap-x-3 p-5">
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
      <Heading level="h2">{title}</Heading>
      {extra}
    </div>
    <div className="flex shrink-0 items-center gap-x-1">
      {editTo && (
        <IconButton size="small" variant="transparent" asChild>
          <Link to={editTo} aria-label={editLabel}>
            <PencilSquare />
          </Link>
        </IconButton>
      )}
      {tools}
    </div>
  </div>
)

export const CardRow = ({
  label,
  hint,
  action,
  top,
  start,
  children,
}: {
  label: string
  /** A short line under the label ("Lo pueden mostrar y vender"). */
  hint?: ReactNode
  action?: ReactNode
  top?: boolean
  /** The value reads from the left, next to the label (long text). */
  start?: boolean
  children?: ReactNode
}) => (
  <div
    className={clx(
      "flex gap-x-5 px-5 py-[15px]",
      top ? "items-start" : "items-center"
    )}
  >
    <div className={clx("flex min-w-0 flex-col", start ? "w-[100px] shrink-0" : "shrink-0")}>
      <Text size="small" leading="compact" weight="plus">
        {label}
      </Text>
      {hint && (
        <Text size="small" leading="compact" className="text-ui-fg-subtle mt-0.5">
          {hint}
        </Text>
      )}
    </div>
    <Text
      size="small"
      leading="compact"
      className={clx(
        "text-ui-fg-subtle min-w-0 flex-1 break-words",
        start || action ? "text-left" : "text-right"
      )}
      asChild
    >
      <div>{children}</div>
    </Text>
    {action && <div className="flex shrink-0 items-center">{action}</div>}
  </div>
)

export const CardNote = ({ children }: { children: ReactNode }) => (
  <Text size="small" className="text-ui-fg-subtle px-5 py-4">
    {children}
  </Text>
)
