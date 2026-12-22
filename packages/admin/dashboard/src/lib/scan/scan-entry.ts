import { isBarcode } from "./barcode"
import { isCharacter } from "./keys"

/** The most time between two keys of a scanner, in ms: few people type that fast. */
const SCAN_GAP_MS = 50

/** A pause this long ends a part: somebody stopped, or the scanner did. */
const PAUSE_MS = 500

/** The fewest characters that are a scan: fewer can be two quick fingers. */
const SCAN_MIN_LENGTH = 6

/** The slow keys that are surely somebody's: a scanner can stall once or twice. */
const TYPED_MIN_SLOW = 3

type Input = Pick<HTMLInputElement, "value" | "selectionStart" | "selectionEnd">

/** The keys that write, and how many came soon after the last one or not. */
type Keys = { characters: number; quick: number; slow: number }

/** What comes into a field in one go. */
type Part<T extends Input> = Keys & {
  input: T
  /** What was around the caret when it began. */
  before: string
  after: string
  /** How many characters have come in. */
  length: number
  last: number | null
}

export type EntryReading<T extends Input> =
  /** Somebody typed: the field's text is what they see. */
  | { kind: "typed" }
  /** A whole scan, without what was in the field. */
  | { kind: "scan"; input: T; code: string }
  /** It may be a part of a scan, or two things together. */
  | { kind: "unsure" }

const isScan = ({ characters, quick, slow }: Keys) =>
  characters >= SCAN_MIN_LENGTH && quick > slow

const isTyping = ({ quick, slow }: Keys) =>
  slow >= TYPED_MIN_SLOW && slow >= quick

/** What came into the field, or nothing when it isn't between what was there. */
const read = <T extends Input>({ before, after, input }: Part<T>) =>
  input.value.length >= before.length + after.length &&
  input.value.startsWith(before) &&
  input.value.endsWith(after)
    ? input.value.slice(before.length, input.value.length - after.length)
    : null

/** Whether the caret is still where the last key left it. */
const isAtCaret = <T extends Input>({
  input,
  before,
  after,
  length,
}: Part<T>) => {
  const end = input.value.length - after.length
  return (
    input.selectionEnd === end &&
    input.selectionStart === (length ? end : before.length)
  )
}

/**
 * Pagly: tells a scan from typing, in a field that may have a code already.
 *
 * The keys only say whether it is a scan: most of them come faster than
 * anybody types. The code is never put together from them. It is read from the
 * field, between the texts that were around the caret, so no control key or
 * character typed some other way can cut it.
 *
 * A pause, the caret elsewhere, text taken out or pasted, or another field ends
 * a part. If somebody surely typed it, it is only what was in the field, and a
 * scan after it replaces it. If not, it may be the start of that scan, unless
 * each of the two is a whole barcode.
 */
export const createScanEntry = <T extends Input>() => {
  let part: Part<T> | null = null
  /** The parts before it that may be the start of a scan. */
  let earlier: (Keys & { isBarcode: boolean }) | null = null

  const endPart = () => {
    if (part?.length && !isTyping(part)) {
      const { value } = part.input
      earlier = {
        characters: part.characters + (earlier?.characters ?? 0),
        quick: part.quick + (earlier?.quick ?? 0),
        slow: part.slow + (earlier?.slow ?? 0) + 1,
        isBarcode:
          (earlier?.isBarcode ?? true) &&
          part.length === value.length &&
          isBarcode(value),
      }
    } else if (part?.length && !earlier?.quick) {
      // Typed, and no scan's keys before it.
      earlier = null
    }
    part = null
  }

  return {
    /** What is there was saved, or asked about: the next key begins an entry. */
    clear: () => {
      part = null
      earlier = null
    },
    /** A scan began before the field was there: this may be the rest of it. */
    cut: () => {
      earlier = {
        characters: Infinity,
        quick: Infinity,
        slow: 0,
        isBarcode: false,
      }
    },
    /** Any key pressed in a field but the one that ends a scan. */
    press: (
      event: Pick<KeyboardEvent, "key" | "timeStamp" | "repeat">,
      input: T
    ) => {
      const isWriting = isCharacter(event)
      if (event.repeat || (part?.length && !isWriting)) {
        return
      }

      const isPaused = (last: number | null) =>
        last !== null && event.timeStamp - last >= PAUSE_MS

      if (
        part &&
        (part.input !== input || !isAtCaret(part) || isPaused(part.last))
      ) {
        endPart()
      }

      if (!part) {
        const start = input.selectionStart ?? input.value.length
        part = {
          input,
          before: input.value.slice(0, start),
          after: input.value.slice(input.selectionEnd ?? start),
          length: 0,
          characters: 0,
          quick: 0,
          slow: 0,
          last: null,
        }
      }

      if (isWriting) {
        part.characters++
        if (part.last !== null) {
          part[event.timeStamp - part.last < SCAN_GAP_MS ? "quick" : "slow"]++
        }
        part.last = event.timeStamp
      }
    },
    /** A field's text changed. */
    input: (input: T) => {
      if (part?.input !== input) {
        return
      }

      // A key adds one character. Anything else is somebody's edit.
      if (read(part)?.length === part.length + 1) {
        part.length++
      } else {
        endPart()
      }
    },
    /** What was entered, once it is to be saved. */
    read: (): EntryReading<T> => {
      const code = part && isScan(part) ? read(part)?.trim() : null
      if (
        part &&
        code &&
        (!earlier || (earlier.isBarcode && isBarcode(code)))
      ) {
        return { kind: "scan", input: part.input, code }
      }

      const isCut =
        earlier &&
        isScan({
          characters: earlier.characters + (part?.characters ?? 0),
          quick: earlier.quick + (part?.quick ?? 0),
          slow: earlier.slow + (part?.slow ?? 0),
        })
      return { kind: isCut ? "unsure" : "typed" }
    },
  }
}
