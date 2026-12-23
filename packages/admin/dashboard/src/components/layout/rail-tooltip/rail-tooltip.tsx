import { Tooltip } from "@medusajs/ui"
import { PropsWithChildren, ReactNode, useContext, useState } from "react"

import { useSidebar } from "../../../providers/sidebar-provider"
import { SidebarPlacementContext } from "../sidebar-collapse-button"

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

  return (
    <Tooltip
      side="right"
      content={content}
      open={open && !!rail && placement === "desktop"}
      onOpenChange={setOpen}
    >
      <div className="w-full min-w-0">{children}</div>
    </Tooltip>
  )
}
