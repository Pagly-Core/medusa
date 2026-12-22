/** The most time between two keys of a scanner, in ms: few people type that fast. */
const SCAN_GAP_MS = 50

/** A pause this long is also what comes between somebody's typing and a scan. */
const PAUSE_MS = 500

/** The fewest characters that are a scan: fewer can be two quick fingers. */
const SCAN_MIN_LENGTH = 6

/** The keys that only a person edits with. */
const EDIT_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "Backspace",
  "Delete",
])

type Input = Pick<HTMLInputElement, "value" | "selectionStart" | "selectionEnd">

type Entry = {
  input: Input
  /** The field's text when it began, and what was around the caret. */
  text: string
  before: string
  after: string
  hasInput: boolean
  gaps: number
  quickGaps: number
  last: number
  isUnsure: boolean
}

export type EntryReading =
  /** Somebody typed: the field's text is what they see. */
  | { kind: "typed" }
  /** All that came in since the scan began, without what was there. */
  | { kind: "scan"; code: string }
  /** A scan, but where it began can't be told: `text` is what was there. */
  | { kind: "unsure"; text: string }

/** What came into the field, or nothing when it isn't between what was there. */
const read = ({ before, after }: Entry, { value }: Input) =>
  value.length >= before.length + after.length &&
  value.startsWith(before) &&
  value.endsWith(after)
    ? value.slice(before.length, value.length - after.length)
    : null

/** Whether the caret is still where the last key left it. */
const isAtCaret = (entry: Entry, input: Input) => {
  const end = input.value.length - entry.after.length
  return (
    input.selectionEnd === end &&
    (entry.hasInput
      ? input.selectionStart === end && read(entry, input) !== null
      : input.selectionStart === entry.before.length)
  )
}

/**
 * Pagly: tells a scan from typing, in a field that may have a code already.
 *
 * The keys only say whether it is a scan: most of them come faster than
 * anybody types. The code is never put together from them. It is read from the
 * field, between the texts that were around the caret, so no pause, control key
 * or character typed some other way can cut it. When a pause inside leaves open
 * whether somebody typed before the scan, it is no code at all.
 */
export const createScanEntry = () => {
  let entry: Entry | null = null
  /** The last key of an entry somebody broke off, and the text before it. */
  let broken: Pick<Entry, "input" | "last" | "text"> | null = null

  const clear = () => {
    entry = null
    broken = null
  }

  const breakOff = () => {
    broken = entry ?? broken
    entry = null
  }

  return {
    clear,
    /** Any key pressed in the field but the one that ends a scan. */
    press: (
      event: Pick<KeyboardEvent, "key" | "timeStamp" | "repeat">,
      input: Input
    ) => {
      if (event.repeat) {
        return
      }
      if (EDIT_KEYS.has(event.key)) {
        breakOff()
        return
      }
      if (entry && (entry.input !== input || !isAtCaret(entry, input))) {
        breakOff()
      }

      if (!entry) {
        // Broken off between two keys of what may be one scan.
        const cut =
          broken?.input === input && event.timeStamp - broken.last < PAUSE_MS
            ? broken
            : null
        const start = input.selectionStart ?? input.value.length
        const end = input.selectionEnd ?? start
        entry = {
          input,
          text: cut?.text ?? input.value,
          before: input.value.slice(0, start),
          after: input.value.slice(end),
          hasInput: false,
          gaps: 0,
          quickGaps: 0,
          last: event.timeStamp,
          isUnsure: !!cut,
        }
        return
      }

      const gap = event.timeStamp - entry.last

      entry.gaps++
      entry.quickGaps += gap < SCAN_GAP_MS ? 1 : 0
      entry.isUnsure ||= gap >= PAUSE_MS
      entry.last = event.timeStamp
    },
    /** The field's text changed. */
    input: (input: Input) => {
      if (entry?.input !== input) {
        return
      }
      entry.hasInput = true
      // Pasted, cut or undone with the mouse, over what was there.
      if (read(entry, input) === null) {
        breakOff()
      }
    },
    /** What the field holds, once it is to be saved. */
    read: (input: Input): EntryReading => {
      if (!entry || entry.input !== input) {
        return { kind: "typed" }
      }

      const code = read(entry, input)
      const isScan =
        entry.gaps + 1 >= SCAN_MIN_LENGTH &&
        entry.quickGaps * 2 > entry.gaps &&
        (code ?? input.value).trim().length >= SCAN_MIN_LENGTH

      if (!isScan) {
        return { kind: "typed" }
      }
      return entry.isUnsure || code === null
        ? { kind: "unsure", text: entry.text }
        : { kind: "scan", code: code.trim() }
    },
  }
}
