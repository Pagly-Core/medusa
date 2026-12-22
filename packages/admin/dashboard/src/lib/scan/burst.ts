/**
 * Pagly: tells a scanner from a person. A scanner types a code one key after
 * another, faster than anybody, and ends it with Enter or Tab. The same rules
 * as the scanner of the preparation screen.
 */

/** The most time between two keys of a scanner, in ms: nobody types that fast. */
export const SCAN_GAP_MS = 50

/** With no key for this long, whoever was typing or scanning has stopped. */
export const PAUSE_MS = 500

/** The fewest keys at a scanner's speed that make a scan. */
const SCAN_MIN_LENGTH = 4

/** What of a key press tells a scanner from a person. */
export type ScanKey = Pick<KeyboardEvent, "key" | "timeStamp"> &
  Partial<
    Pick<
      KeyboardEvent,
      | "ctrlKey"
      | "metaKey"
      | "altKey"
      | "isComposing"
      | "repeat"
      | "getModifierState"
    >
  >

/** The key that ends a scan. */
export const isScanEnd = ({ key }: Pick<ScanKey, "key">) =>
  key === "Enter" || key === "Tab"

/** Whether the press writes a character: not a shortcut, though AltGr writes. */
export const isCharacter = (key: ScanKey) =>
  key.key.length === 1 &&
  !key.isComposing &&
  !key.repeat &&
  (!!key.getModifierState?.("AltGraph") ||
    !(key.ctrlKey || key.metaKey || key.altKey))

export type BurstStep =
  | { kind: "none" | "character" }
  | { kind: "code"; code: string }

/**
 * Reads the codes scanned out of the keys pressed. The times are the presses'
 * own, so a busy page that handles them late still tells them apart. A scanner
 * can stall inside a code: its code is every key since the last pause, never
 * only those after the stall.
 */
export const createBurst = () => {
  let text = ""
  let quick = 0
  let isScan = false
  let last = Number.NEGATIVE_INFINITY

  const clear = () => {
    text = ""
    quick = 0
    isScan = false
    last = Number.NEGATIVE_INFINITY
  }

  return {
    push: (key: ScanKey): BurstStep => {
      const gap = key.timeStamp - last
      if (gap >= PAUSE_MS) {
        clear()
      }

      if (isCharacter(key)) {
        text += key.key
        quick = gap < SCAN_GAP_MS ? quick + 1 : 1
        isScan ||= quick >= SCAN_MIN_LENGTH
        last = key.timeStamp
        return { kind: "character" }
      }

      // Shift comes between a scanner's characters, and is none of them.
      if (key.key.length !== 1 && !isScanEnd(key)) {
        return { kind: "none" }
      }

      const code = isScan && isScanEnd(key) ? text.trim() : ""
      clear()
      return code ? { kind: "code", code } : { kind: "none" }
    },
  }
}
