import { PAUSE_MS, SCAN_GAP_MS, isCharacter, isScanEnd } from "./burst"

type EarlyKeys = {
  /** Whether keys are coming and the edit isn't open yet. */
  isGoing: () => boolean
  drop: (onDropped: () => void) => () => void
  stop: () => void
}

const createEarlyKeys = (): EarlyKeys => {
  let hasKeys = false
  let hasEnded = false
  let lastAt = Number.NEGATIVE_INFINITY
  /** Set once the edit is open: from then on the keys are dropped. */
  let say: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    clearTimeout(timer)
    document.removeEventListener("keydown", handleKey, true)
  }

  const finish = () => {
    stop()
    say?.()
  }

  /** Ends after a pause; a short one after Enter, as a scanner can send two. */
  const finishLater = () => {
    clearTimeout(timer)
    timer = setTimeout(finish, hasEnded ? SCAN_GAP_MS : PAUSE_MS)
  }

  const handleKey = (event: KeyboardEvent) => {
    if (isCharacter(event)) {
      // The next code, right after the one dropped: it counts, whole.
      if (say && hasEnded) {
        finish()
        return
      }
      hasKeys = true
      hasEnded = false
    } else if (hasKeys && isScanEnd(event)) {
      hasEnded = true
    } else {
      return
    }

    if (say) {
      event.preventDefault()
      event.stopPropagation()
      finishLater()
    } else {
      lastAt = performance.now()
    }
  }

  document.addEventListener("keydown", handleKey, true)

  return {
    isGoing: () => performance.now() - lastAt < PAUSE_MS,
    drop: (onDropped) => {
      lastAt = Number.NEGATIVE_INFINITY
      if (!hasKeys) {
        stop()
        return () => {}
      }

      say = onDropped
      finishLater()
      return () => {
        clearTimeout(timer)
        say = null
      }
    },
    stop,
  }
}

let current: EarlyKeys | null = null

/**
 * Watches the keys pressed from the click that opens an edit until it opens. A
 * scan can begin in between, and only its end would reach the field.
 */
export const watchEarlyKeys = () => {
  // The scan's own Enter, on the pencil that still has the focus.
  if (current?.isGoing()) {
    return
  }

  current?.stop()
  current = createEarlyKeys()
}

/**
 * Once the edit is open: if keys came before it, drops the rest of them until
 * Enter, Tab or a pause, and says so. With none, every key counts. Returns what
 * stops it.
 */
export const dropEarlyKeys = (onDropped: () => void) =>
  current?.drop(onDropped) ?? (() => {})
