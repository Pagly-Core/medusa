import { Tooltip } from "@medusajs/ui"
import {
  FocusEvent,
  PropsWithChildren,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react"

import { useSidebar } from "../../../providers/sidebar-provider"
import { SidebarPlacementContext } from "../sidebar-collapse-button"

/**
 * Pagly: focus that the pointer brought, such as a closed menu's, given back
 * to its button. The tooltip opens for the keyboard's alone.
 */
const leavePointerFocus = (event: FocusEvent) => {
  if (!event.target.matches(":focus-visible")) {
    event.preventDefault()
  }
}

/**
 * Pagly: on the rail an icon says its name beside it, to the pointer and the
 * keyboard. The open sidebar and the phone's sheet show the name already, so
 * there it stays closed: always the same elements, so collapsing moves the
 * row instead of drawing another.
 */
export const RailTooltip = ({
  content,
  children,
}: PropsWithChildren<{ content: ReactNode }>) => {
  const { rail } = useSidebar()
  const placement = useContext(SidebarPlacementContext)
  const [open, setOpen] = useState(false)
  const speaks = !!rail && placement === "desktop" && !!content

  // While it is held closed it never hears the pointer leave, so a wish to
  // open from then is not kept for the rail.
  useEffect(() => {
    if (!speaks) {
      setOpen(false)
    }
  }, [speaks])

  return (
    <Tooltip
      side="right"
      className="[overflow-wrap:anywhere]"
      content={content}
      open={open && speaks}
      onOpenChange={(next) => setOpen(next && speaks)}
    >
      <div className="w-full min-w-0" onFocus={leavePointerFocus}>
        {children}
      </div>
    </Tooltip>
  )
}
