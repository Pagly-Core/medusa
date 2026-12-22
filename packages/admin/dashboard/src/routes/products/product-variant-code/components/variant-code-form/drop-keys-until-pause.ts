/** Longer than a scanner takes between two keys, shorter than a person notices. */
const PAUSE_MS = 100

/**
 * Drops what is typed until no key comes for a moment, and says when a whole
 * scan went by. Returns what stops it.
 */
export const dropKeysUntilPause = (onScanDropped: () => void) => {
  let hasDropped = false

  const drop = (event: KeyboardEvent) => {
    if (event.key.length > 1 && event.key !== "Enter") {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    clearTimeout(pause)
    pause = setTimeout(stop, PAUSE_MS)

    if (event.key !== "Enter") {
      hasDropped = true
    } else if (hasDropped) {
      hasDropped = false
      onScanDropped()
    }
  }

  const stop = () => {
    clearTimeout(pause)
    document.removeEventListener("keydown", drop, true)
  }

  let pause = setTimeout(stop, PAUSE_MS)
  document.addEventListener("keydown", drop, true)

  return stop
}
