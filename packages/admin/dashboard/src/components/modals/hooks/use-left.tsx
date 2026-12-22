import { useEffect, useRef } from "react"

/**
 * Pagly: whether the page that called it was left. For an answer that can
 * take long (buying a label): whoever left meanwhile isn't moved by it.
 */
export const useLeft = () => {
  const left = useRef(false)

  useEffect(() => {
    left.current = false
    return () => {
      left.current = true
    }
  }, [])

  return left
}
