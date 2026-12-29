import { ExclamationCircle } from "@medusajs/icons"
import { Tooltip } from "@medusajs/ui"
import { useState } from "react"

/**
 * Pagly: something to know of a cell's price, which can be saved as it is. The
 * words show with no pointer over them while the cell is the one selected, so
 * they are there with the keyboard and on a phone too.
 */
export const PriceNote = ({
  id,
  note,
  isAnchor,
}: {
  id?: string
  note: string
  isAnchor: boolean
}) => {
  const [isShown, setIsShown] = useState(false)

  return (
    <Tooltip
      content={note}
      open={isAnchor || isShown}
      onOpenChange={setIsShown}
      hideWhenDetached
    >
      <ExclamationCircle
        id={id}
        className="text-ui-tag-orange-icon"
        role="img"
        aria-label={note}
      />
    </Tooltip>
  )
}
