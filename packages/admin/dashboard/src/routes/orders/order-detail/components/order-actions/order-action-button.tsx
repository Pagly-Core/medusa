import { Button, clx, IconButton, Popover, Text } from "@medusajs/ui"
import { ComponentPropsWithoutRef, forwardRef, useId, useState } from "react"
import { Link } from "react-router-dom"

import { OrderAction } from "./use-order-actions"

type ControlProps = Omit<
  ComponentPropsWithoutRef<typeof Button>,
  "size" | "variant"
> & { iconOnly?: boolean }

/** A button of the page's cards, or a pencil: a finger tall on a phone. */
const Control = forwardRef<HTMLButtonElement, ControlProps>(
  ({ iconOnly, className, ...props }, ref) =>
    iconOnly ? (
      <IconButton
        ref={ref}
        size="small"
        variant="transparent"
        className={clx("max-md:size-11", className)}
        {...props}
      />
    ) : (
      <Button
        ref={ref}
        size="small"
        variant="secondary"
        className={clx("max-md:min-h-11", className)}
        {...props}
      />
    )
)
Control.displayName = "OrderActionButton.Control"

type OrderActionButtonProps = {
  action: OrderAction
  /** Only its icon, as the pencils are: the name is for who can't see it. */
  iconOnly?: boolean
  /** What to say under the reason, while the action can't be done. */
  note?: string
  /** What can be done instead, offered under the reason. */
  instead?: OrderAction[]
  className?: string
}

/**
 * Pagly: an order's action, by its name. One that can't be done now stays in
 * its place, grey, and pressing it says why: a phone has no hover, and a
 * button that does nothing says nothing.
 */
export const OrderActionButton = ({
  action,
  iconOnly,
  note,
  instead = [],
  className,
}: OrderActionButtonProps) => {
  const [isOpen, setIsOpen] = useState(false)
  const reasonId = useId()
  const { label, icon, off, to, onClick } = action

  const shared = {
    iconOnly,
    className,
    "aria-label": iconOnly ? label : undefined,
  }
  const face = iconOnly ? icon : label

  if (off) {
    return (
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <Popover.Trigger asChild>
          <Control
            {...shared}
            type="button"
            aria-disabled
            className={clx(
              className,
              iconOnly
                ? "text-ui-fg-disabled hover:text-ui-fg-disabled"
                : "bg-ui-bg-disabled hover:bg-ui-bg-disabled active:bg-ui-bg-disabled text-ui-fg-subtle after:hidden"
            )}
          >
            {face}
          </Control>
        </Popover.Trigger>
        <Popover.Content
          align="end"
          collisionPadding={8}
          aria-label={label}
          aria-describedby={reasonId}
          className="w-[280px] max-w-[calc(100vw-16px)] p-4"
        >
          <div id={reasonId}>
            <Text size="small" weight="plus">
              {off}
            </Text>
            {note && (
              <Text size="small" className="text-ui-fg-subtle">
                {note}
              </Text>
            )}
          </div>
          {!!instead.length && (
            <div
              className="mt-3 flex flex-wrap gap-2"
              onClick={() => setIsOpen(false)}
            >
              {instead.map((other) => (
                <OrderActionButton key={other.label} action={other} />
              ))}
            </div>
          )}
        </Popover.Content>
      </Popover>
    )
  }

  if (to) {
    return (
      <Control {...shared} asChild>
        <Link to={to}>{face}</Link>
      </Control>
    )
  }

  return (
    <Control {...shared} type="button" onClick={onClick}>
      {face}
    </Control>
  )
}
