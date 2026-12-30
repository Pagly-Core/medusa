import { useCallback, useEffect, useRef } from "react"

/**
 * Pagly: what a form saves by itself as its fields are left, for the button
 * that confirms the whole to wait for. A save that is refused has already said
 * why and put its field back, and the press it came with goes no further.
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

  /** Follows a save. One that never reaches the server answers `false`. */
  const track = useCallback((save: Promise<unknown>) => {
    const isSaved = save.then(
      (answer) => answer !== false,
      () => false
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
