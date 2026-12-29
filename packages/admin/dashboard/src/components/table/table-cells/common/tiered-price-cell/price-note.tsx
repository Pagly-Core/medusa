import { ExclamationCircle } from "@medusajs/icons"
import { Tooltip } from "@medusajs/ui"
import { MouseEventHandler } from "react"

/**
 * Pagly: something to know of a cell's price, which can be saved as it is. Its
 * words open only with the pointer over it: those of the selected cell are
 * under the grid, where they cover no cell and take no key.
 */
export const PriceNote = ({
  id,
  note,
  onMouseDown,
}: {
  id?: string
  note: string
  /** The cell's own: a press on the icon is one on the cell. */
  onMouseDown?: MouseEventHandler
}) => (
  <Tooltip content={note}>
    <ExclamationCircle
      id={id}
      className="text-ui-tag-orange-icon"
      role="img"
      aria-label={note}
      onMouseDown={onMouseDown}
    />
  </Tooltip>
)
