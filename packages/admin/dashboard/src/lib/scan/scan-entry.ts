import { isCharacter } from "./keys"

/** The most time between two keys of a scanner, in ms: few people type that fast. */
const SCAN_GAP_MS = 50

/** A pause this long is also what comes between somebody's typing and a scan. */
const PAUSE_MS = 500

/** The fewest characters that are a scan: fewer can be two quick fingers. */
const SCAN_MIN_LENGTH = 6

/** Keys that only change others. Somebody's capital has one just before it. */
const MODIFIERS = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "CapsLock",
])

type Input = Pick<HTMLInputElement, "value" | "selectionStart" | "selectionEnd">

type Entry<T extends Input> = {
  input: T
  /** What was around the caret when it began. */
  before: string
  after: string
  /** The text of each field it went to, as it was. */
  texts: Map<T, string>
  hasInput: boolean
  /** How many characters have come in. */
  length: number
  /** The keys that write, and how many came soon after the last key or not. */
  characters: number
  quick: number
  slow: number
  last: number
  /** Whether it can be the parts of more than one thing. */
  isBroken: boolean
}

export type EntryReading<T extends Input> =
  /** Somebody typed: the field's text is what they see. */
  | { kind: "typed" }
  /** All that came in since the scan began, without what was there. */
  | { kind: "scan"; input: T; code: string }
  /** A scan, but not surely a whole one: `texts` is what was there. */
  | { kind: "unsure"; texts: Map<T, string> }

/** What came into the field, or nothing when it isn't between what was there. */
const read = <T extends Input>({ before, after, input }: Entry<T>) =>
  input.value.length >= before.length + after.length &&
  input.value.startsWith(before) &&
  input.value.endsWith(after)
    ? input.value.slice(before.length, input.value.length - after.length)
    : null

/** Whether the caret is still where the last key left it. */
const isAtCaret = <T extends Input>(entry: Entry<T>) => {
  const { value, selectionStart, selectionEnd } = entry.input
  const end = value.length - entry.after.length
  return (
    selectionEnd === end &&
    selectionStart === (entry.hasInput ? end : entry.before.length)
  )
}

/**
 * Pagly: tells a scan from typing, in a field that may have a code already.
 *
 * The keys only say whether it is a scan: most of them come faster than
 * anybody types. The code is never put together from them. It is read from the
 * field, between the texts that were around the caret, so no pause, control key
 * or character typed some other way can cut it.
 *
 * All that comes in until it is saved is one entry. Once something breaks it (a
 * pause, the caret elsewhere, text taken out or pasted, another field), what
 * comes next may be the rest of a scan as much as a new one: with a scan's keys
 * in it, it is no code at all.
 */
export const createScanEntry = <T extends Input>() => {
  let entry: Entry<T> | null = null

  return {
    /** What is there was saved, or put back: the next key begins an entry. */
    clear: () => {
      entry = null
    },
    /** Any key pressed in a field but the one that ends a scan. */
    press: (
      event: Pick<KeyboardEvent, "key" | "timeStamp" | "repeat">,
      input: T
    ) => {
      if (event.repeat || MODIFIERS.has(event.key)) {
        return
      }

      if (entry && entry.input !== input) {
        // Somebody typed in the other field, or nothing came into it.
        if (!entry.hasInput || (entry.slow && entry.slow >= entry.quick)) {
          entry = null
        } else {
          entry.isBroken = true
          entry.input = input
          entry.texts.has(input) || entry.texts.set(input, input.value)
        }
      } else if (entry && !isAtCaret(entry)) {
        if (entry.hasInput) {
          entry.isBroken = true
        } else {
          entry = null
        }
      }

      const gap = entry ? event.timeStamp - entry.last : null

      if (!entry) {
        const start = input.selectionStart ?? input.value.length
        entry = {
          input,
          before: input.value.slice(0, start),
          after: input.value.slice(input.selectionEnd ?? start),
          texts: new Map([[input, input.value]]),
          hasInput: false,
          length: 0,
          characters: 0,
          quick: 0,
          slow: 0,
          last: event.timeStamp,
          isBroken: false,
        }
      }

      if (gap !== null) {
        entry.isBroken ||= entry.hasInput && gap >= PAUSE_MS
        entry.last = event.timeStamp
      }
      if (isCharacter(event)) {
        entry.characters++
        entry.quick += gap !== null && gap < SCAN_GAP_MS ? 1 : 0
        entry.slow += gap !== null && gap >= SCAN_GAP_MS ? 1 : 0
      }
    },
    /** A field's text changed. */
    input: (input: T) => {
      if (entry?.input !== input) {
        return
      }

      const text = read(entry)
      if (!entry.hasInput && !text) {
        // Somebody took out what was there, before anything came.
        return
      }

      // A key adds one character. Anything else is somebody's edit.
      entry.isBroken ||= text?.length !== entry.length + 1
      entry.length = text?.length ?? entry.length
      entry.hasInput = true
    },
    /** What was entered, once it is to be saved. */
    read: (): EntryReading<T> => {
      if (
        !entry ||
        entry.characters < SCAN_MIN_LENGTH ||
        entry.quick <= entry.slow
      ) {
        return { kind: "typed" }
      }

      const code = read(entry)?.trim()
      if (entry.isBroken || code === undefined) {
        return { kind: "unsure", texts: entry.texts }
      }
      return code
        ? { kind: "scan", input: entry.input, code }
        : { kind: "typed" }
    },
  }
}
