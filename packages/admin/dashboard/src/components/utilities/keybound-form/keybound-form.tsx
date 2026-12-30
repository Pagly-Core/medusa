import { clx } from "@medusajs/ui"
import * as React from "react"

import { useNumbersAreRead } from "../../../hooks/use-numbers-are-read"

/**
 * Pagly: leaves the field Ctrl+Enter is pressed in, as going to the button
 * does. Many keep what was typed only then: a grid's cells, tags, and the
 * quantities of a claim. In the same handler that sends, not on the way down:
 * a field that goes away once it is left would take the key press with it.
 */
const leaveField = ({
  key,
  metaKey,
  ctrlKey,
  target,
  currentTarget: form,
}: React.KeyboardEvent<HTMLFormElement>) => {
  if (
    key !== "Enter" ||
    !(metaKey || ctrlKey) ||
    !(
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement
    )
  ) {
    return
  }

  if (form.contains(target)) {
    // The form hears the next press too, when this one comes to nothing.
    form.focus({ preventScroll: true })
  } else {
    // In a popover of the form's.
    target.blur()
  }
}

/**
 * A form that can only be submitted when using the meta or control key.
 */
export const KeyboundForm = React.forwardRef<
  HTMLFormElement,
  React.FormHTMLAttributes<HTMLFormElement>
>(({ onSubmit, onKeyDown, className, ...rest }, ref) => {
  const numbersAreRead = useNumbersAreRead()

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Pagly: a number that couldn't be read is never saved.
    if (numbersAreRead(event.currentTarget)) {
      onSubmit?.(event)
    }
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter") {
      if (
        event.target instanceof HTMLTextAreaElement &&
        !(event.metaKey || event.ctrlKey)
      ) {
        return
      }

      event.preventDefault()

      if (event.metaKey || event.ctrlKey) {
        handleSubmit(event)
      }
    }
  }

  return (
    <form
      {...rest}
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        leaveField(event)
        ;(onKeyDown ?? handleKeyDown)(event)
      }}
      tabIndex={-1}
      className={clx("outline-none", className)}
      ref={ref}
    />
  )
})

KeyboundForm.displayName = "KeyboundForm"
