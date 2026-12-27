import { DropdownMenu, IconButton, clx } from "@medusajs/ui"

import { EllipsisHorizontal } from "@medusajs/icons"
import { PropsWithChildren, ReactNode } from "react"
import { Link } from "react-router-dom"
import { ConditionalTooltip } from "../conditional-tooltip"
import { useDocumentDirection } from "../../../hooks/use-document-direction"

export type Action = {
  icon: ReactNode
  label: string
  disabled?: boolean
  /**
   * Optional tooltip to display when a disabled action is hovered.
   */
  disabledTooltip?: string | ReactNode
  /** Pagly: why it is disabled, in words under its label: a phone has no hover. */
  disabledHint?: string
  /** Pagly: it can't be undone, as canceling an order: red, and last. */
  danger?: boolean
} & (
  | {
      to: string
      onClick?: never
      href?: never
    }
  | {
      onClick: () => void
      to?: never
      href?: never
    }
  // Pagly: a page outside the admin, such as the online store, in a new tab.
  | {
      href: string
      to?: never
      onClick?: never
    }
)

export type ActionGroup = {
  actions: Action[]
}

export type ActionMenuProps = PropsWithChildren<{
  groups: ActionGroup[]
  variant?: "transparent" | "primary"
  align?: "start" | "center" | "end"
}>

export const ActionMenu = ({
  groups,
  variant = "transparent",
  align,
  children,
}: ActionMenuProps) => {
  const direction = useDocumentDirection()
  const inner = children ?? (
    <IconButton size="small" variant={variant}>
      <EllipsisHorizontal />
    </IconButton>
  )

  return (
    <DropdownMenu dir={direction}>
      <DropdownMenu.Trigger asChild>{inner}</DropdownMenu.Trigger>
      <DropdownMenu.Content align={align}>
        {groups.map((group, index) => {
          if (!group.actions.length) {
            return null
          }

          const isLast = index === groups.length - 1

          return (
            <DropdownMenu.Group key={index}>
              {group.actions.map((action, index) => {
                const Wrapper = action.disabledTooltip
                  ? ({ children }: { children: ReactNode }) => (
                      <ConditionalTooltip
                        showTooltip={action.disabled}
                        content={action.disabledTooltip}
                        side="right"
                      >
                        <div>{children}</div>
                      </ConditionalTooltip>
                    )
                  : "div"

                // Pagly: one with its reason in words is still reached with
                // the keyboard, so it is heard. Pressing it does nothing.
                if (action.disabled && action.disabledHint) {
                  return (
                    <div key={index}>
                      <DropdownMenu.Item
                        aria-disabled
                        onSelect={(e) => e.preventDefault()}
                        onClick={(e) => e.stopPropagation()}
                        className="text-ui-fg-disabled focus:text-ui-fg-disabled [&_svg]:text-ui-fg-disabled flex cursor-not-allowed items-center gap-x-2"
                      >
                        {action.icon}
                        <ActionLabel {...action} />
                      </DropdownMenu.Item>
                    </div>
                  )
                }

                if (action.onClick) {
                  return (
                    <Wrapper key={index}>
                      <DropdownMenu.Item
                        disabled={action.disabled}
                        onClick={(e) => {
                          e.stopPropagation()
                          action.onClick()
                        }}
                        className={clx(
                          "[&_svg]:text-ui-fg-subtle flex items-center gap-x-2",
                          {
                            "[&_svg]:text-ui-fg-disabled": action.disabled,
                            "text-ui-fg-error [&_svg]:text-ui-fg-error focus:text-ui-fg-error":
                              action.danger && !action.disabled,
                          }
                        )}
                      >
                        {action.icon}
                        <ActionLabel {...action} />
                      </DropdownMenu.Item>
                    </Wrapper>
                  )
                }

                if (action.href) {
                  return (
                    <Wrapper key={index}>
                      <DropdownMenu.Item
                        className={clx(
                          "[&_svg]:text-ui-fg-subtle flex items-center gap-x-2",
                          {
                            "[&_svg]:text-ui-fg-disabled": action.disabled,
                          }
                        )}
                        asChild
                        disabled={action.disabled}
                      >
                        <a
                          href={action.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {action.icon}
                          <ActionLabel {...action} />
                        </a>
                      </DropdownMenu.Item>
                    </Wrapper>
                  )
                }

                return (
                  <Wrapper key={index}>
                    <DropdownMenu.Item
                      className={clx(
                        "[&_svg]:text-ui-fg-subtle flex items-center gap-x-2",
                        {
                          "[&_svg]:text-ui-fg-disabled": action.disabled,
                        }
                      )}
                      asChild
                      disabled={action.disabled}
                    >
                      <Link
                        to={action.to!}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {action.icon}
                        <ActionLabel {...action} />
                      </Link>
                    </DropdownMenu.Item>
                  </Wrapper>
                )
              })}
              {!isLast && <DropdownMenu.Separator />}
            </DropdownMenu.Group>
          )
        })}
      </DropdownMenu.Content>
    </DropdownMenu>
  )
}

const ActionLabel = ({
  label,
  disabled,
  disabledHint,
}: Pick<Action, "label" | "disabled" | "disabledHint">) =>
  disabled && disabledHint ? (
    <span className="flex flex-col">
      <span>{label}</span>
      <span className="txt-compact-xsmall text-ui-fg-subtle">
        {disabledHint}
      </span>
    </span>
  ) : (
    <span>{label}</span>
  )
