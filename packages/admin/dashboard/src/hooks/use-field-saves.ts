import { toast } from "@medusajs/ui"
import { useCallback, useEffect, useRef } from "react"

/**
 * Pagly: what a form saves by itself as its fields are left, for the button
 * that confirms the whole to wait for. A refused one says why and stops the
 * press it came with, so nothing is confirmed over it unseen.
 */
export const useFieldSaves = () => {
  const saving = useRef(new Set<Promise<boolean>>())
  const isRefused = useRef(false)
  const isWaiting = useRef(false)

  // One refused before this press was seen. Pressing a button leaves the
  // field after this, and Ctrl+Enter too.
  useEffect(() => {
    const forget = () => {
      isRefused.current = false
    }

    document.addEventListener("pointerdown", forget, true)
    document.addEventListener("keydown", forget, true)

    return () => {
      document.removeEventListener("pointerdown", forget, true)
      document.removeEventListener("keydown", forget, true)
    }
  }, [])

  /**
   * Follows a save. When it is refused, `putBack` returns the field to what is
   * saved. Said here and not in the mutation's own `onError`: that one is told
   * of its last call alone, and a form's lines share it. A save that refuses
   * by itself, having said why, answers `false`.
   */
  const track = useCallback((save: Promise<unknown>, putBack?: () => void) => {
    const isSaved = save.then(
      (answer) => answer !== false,
      (error: Error) => {
        putBack?.()
        toast.error(error.message)
        return false
      }
    )
    saving.current.add(isSaved)

    void isSaved.then((saved) => {
      saving.current.delete(isSaved)
      isRefused.current ||= !saved
    })
  }, [])

  /**
   * Whether every save went through, once they are over. False as well for a
   * press that comes while another waits here.
   */
  const settle = useCallback(async () => {
    if (isWaiting.current) {
      return false
    }

    isWaiting.current = true
    const saves = await Promise.all(saving.current)
    isWaiting.current = false

    return saves.every(Boolean) && !isRefused.current
  }, [])

  return { track, settle }
}

export type FieldSaves = ReturnType<typeof useFieldSaves>
