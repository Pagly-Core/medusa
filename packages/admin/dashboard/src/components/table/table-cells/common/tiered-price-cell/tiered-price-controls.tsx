import { ArrowsPointingOut, CircleSliders } from "@medusajs/icons"
import { clx } from "@medusajs/ui"
import { MouseEventHandler, useEffect, useRef } from "react"

import { PriceNote } from "./price-note"

export interface TieredPriceControlsProps {
  isTiered: boolean
  isAnchor: boolean
  onOpenModal: () => void
  symbolWidth?: number
  /** Pagly: what the cell says of its price. */
  note?: string
  noteId?: string
  onNoteMouseDown?: MouseEventHandler
}

export const TieredPriceControls = ({
  isTiered,
  isAnchor,
  onOpenModal,
  symbolWidth,
  note,
  noteId,
  onNoteMouseDown,
}: TieredPriceControlsProps) => {
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isAnchor && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault()
        buttonRef.current?.click()
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [isAnchor])

  return (
    <div
      className="absolute inset-y-0 z-[3] flex w-fit items-center justify-center gap-x-1"
      style={{
        left: symbolWidth ? `${symbolWidth + 16 + 4}px` : undefined,
      }}
    >
      {note && (
        <PriceNote id={noteId} note={note} onMouseDown={onNoteMouseDown} />
      )}
      {isTiered && !isAnchor && (
        <div className="flex size-[15px] items-center justify-center group-hover/container:hidden">
          <CircleSliders className="text-ui-fg-interactive" />
        </div>
      )}
      <button
        ref={buttonRef}
        type="button"
        className={clx(
          "hover:text-ui-fg-subtle text-ui-fg-muted transition-fg hidden size-[15px] items-center justify-center rounded-md bg-transparent group-hover/container:flex",
          { flex: isAnchor }
        )}
        onClick={onOpenModal}
      >
        <ArrowsPointingOut />
      </button>
    </div>
  )
}
