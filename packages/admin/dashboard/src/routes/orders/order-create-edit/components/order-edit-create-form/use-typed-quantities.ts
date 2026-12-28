import { useCallback, useRef, useState } from "react"

export type TypedQuantity = {
  /** As its field gives it: a number, or the text that wasn't one. */
  value: string
  /** Why the edit doesn't have it; undefined when it does, or will. */
  problem?: string
}

/**
 * Pagly: the quantities typed in an edit that its lines don't show yet. One
 * that was refused stays here, so the edit isn't applied without it.
 */
export const useTypedQuantities = () => {
  const [typed, setTyped] = useState<Record<string, TypedQuantity>>({})
  const latest = useRef(typed)
  const saving = useRef(new Set<Promise<unknown>>())

  const set = useCallback((lineId: string, quantity?: TypedQuantity) => {
    const { [lineId]: _, ...rest } = latest.current
    latest.current = quantity ? { ...rest, [lineId]: quantity } : rest
    setTyped(latest.current)
  }, [])

  const track = useCallback((save: Promise<unknown>) => {
    saving.current.add(save)
    void save.finally(() => saving.current.delete(save))
  }, [])

  /** What was refused, once everything typed was saved or wasn't. */
  const settle = useCallback(async (lineIds: string[]) => {
    await Promise.all(saving.current)
    return lineIds
      .map((id) => latest.current[id]?.problem)
      .find((problem) => !!problem)
  }, [])

  return { typed, set, track, settle }
}

export type TypedQuantities = ReturnType<typeof useTypedQuantities>
