import { isCharacter, isScanEnd } from "./keys"

type EarlyKeys = {
  /** The last keys: none, a code still coming, or one that ended. */
  state: "none" | "coming" | "ended"
  stop: () => void
}

let current: EarlyKeys | null = null

/**
 * Watches the keys pressed from the click that opens an edit until it opens, or
 * from the first its route is asked for when there was no click. A scan can
 * begin in between, and only its end would reach the field.
 */
export const watchEarlyKeys = (click?: { detail: number }) => {
  if (current && !click) {
    return
  }

  // The scan's own Enter, on the pencil that still has the focus.
  if (current && current.state !== "none" && click?.detail === 0) {
    return
  }

  current?.stop()

  const handleKey = (event: KeyboardEvent) => {
    if (isCharacter(event)) {
      keys.state = "coming"
    } else if (isScanEnd(event) && keys.state === "coming") {
      keys.state = "ended"
    }
  }

  const keys: EarlyKeys = {
    state: "none",
    stop: () => document.removeEventListener("keydown", handleKey, true),
  }

  document.addEventListener("keydown", handleKey, true)
  current = keys
}

/** Once the edit is open: what came before it, told once. */
export const takeEarlyKeys = (): EarlyKeys["state"] => {
  const state = current?.state ?? "none"
  current?.stop()
  current = null
  return state
}
