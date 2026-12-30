import * as React from "react"

import { useNumbersAreRead } from "../../../hooks/use-numbers-are-read"

/**
 * Pagly: leaves the field Ctrl+Enter is pressed in, as going to the button
 * does. Many keep what was typed only then: a grid's cells, tags, and the
 * quantities of a claim. As the key goes down, so before any handler sends.
 */
const leaveField = ({
  key,
  metaKey,
  ctrlKey,
  target,
}: React.KeyboardEvent<HTMLFormElement>) => {
  if (
    key === "Enter" &&
    (metaKey || ctrlKey) &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement)
  ) {
    target.blur()
  }
}

/**
 * A form that can only be submitted when using the meta or control key.
 */
export const KeyboundForm = React.forwardRef<
  HTMLFormElement,
  React.FormHTMLAttributes<HTMLFormElement>
>(({ onSubmit, onKeyDown, ...rest }, ref) => {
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
      onKeyDownCapture={leaveField}
      onKeyDown={onKeyDown ?? handleKeyDown}
      ref={ref}
    />
  )
})

KeyboundForm.displayName = "KeyboundForm"
