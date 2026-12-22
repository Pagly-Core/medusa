import { describe, expect, it } from "vitest"

import { createScanEntry } from "../scan-entry"

/** A field and a clock: `gap` is the time before each key. */
const openField = (value = "", start = 0, end = value.length) => {
  const input = { value, selectionStart: start, selectionEnd: end }
  const entry = createScanEntry()
  let now = 1000

  const press = (key: string, gap: number, held = {}) => {
    now += gap
    entry.press({ key, timeStamp: now, repeat: false, ...held }, input)
  }
  const write = (text: string) => {
    const at = input.selectionStart + text.length
    input.value =
      input.value.slice(0, input.selectionStart) +
      text +
      input.value.slice(input.selectionEnd)
    input.selectionStart = at
    input.selectionEnd = at
    entry.input(input)
  }
  const type = (text: string, gap: number) => {
    for (const char of text) {
      press(char, gap)
      write(char)
    }
  }

  return { input, entry, press, write, type, read: () => entry.read(input) }
}

const CODES = {
  "EAN-8": "73513537",
  "UPC-A": "012345678905",
  "EAN-13": "7730001000015",
  "GTIN-14": "17730001000012",
  "Code 128": "CAJA-2026/12-LOTE.000123-UY",
  "GS1-128": "0107730001000015172612311099LOTE99",
}

/** What surrounds the caret as the scan begins. */
const PLACES: [string, Parameters<typeof openField>][] = [
  ["an empty field", []],
  ["a code selected", ["7730001000048"]],
  ["a caret at the start", ["7730001000048", 0, 0]],
  ["a caret in the middle", ["7730001000048", 7, 7]],
  ["a caret at the end", ["7730001000048", 13, 13]],
  ["a part selected", ["7730001000048", 3, 9]],
]

const STALLS = [50, 90, 200, 450, 499, 500, 600, 1000, 3000]

describe("a scan", () => {
  describe.each(Object.entries(CODES))("of a %s", (_name, code) => {
    it.each(PLACES)("is all of it, in %s", (_place, start) => {
      for (const gap of [0, 1, 8, 25, 49]) {
        const field = openField(...start)
        field.type(code, gap)
        expect(field.read()).toEqual({ kind: "scan", code })
      }
    })

    it.each(PLACES)(
      "is all of it or none when the scanner stalls, in %s",
      (_place, start) => {
        for (const stall of STALLS) {
          for (let at = 1; at < code.length; at++) {
            const field = openField(...start)
            field.type(code.slice(0, at), 8)
            field.type(code[at], stall)
            field.type(code.slice(at + 1), 8)
            expect(field.read()).toEqual(
              stall < 500
                ? { kind: "scan", code }
                : { kind: "unsure", text: start[0] ?? "" }
            )
          }
        }
      }
    )

    it.each(PLACES)(
      "is not ended by a key that writes nothing, nor cut by one written later, in %s",
      (_place, start) => {
        for (let at = 0; at <= code.length; at++) {
          for (const keys of [["Control", "]"], ["F8"], ["Shift"]]) {
            const field = openField(...start)
            field.type(code.slice(0, at), 8)
            keys.forEach((key) => field.press(key, 8))
            field.type(code.slice(at), 8)
            expect(field.read()).toEqual({ kind: "scan", code })
          }

          // Alt and the character's number: written as Alt goes up.
          const field = openField(...start)
          field.type(code.slice(0, at), 8)
          for (const key of ["Alt", "0", "2", "3", "3"]) {
            field.press(key, 8)
          }
          field.write("é")
          field.type(code.slice(at), 8)
          expect(field.read()).toEqual({
            kind: "scan",
            code: `${code.slice(0, at)}é${code.slice(at)}`,
          })
        }
      }
    )
  })

  it("is read whole however late somebody ends it", () => {
    const field = openField("OLD-1", 5, 5)
    field.type(CODES["EAN-13"], 8)
    expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
  })

  it("over the same code, or one that begins with it, is all of it", () => {
    for (const old of ["7730", CODES["EAN-13"]]) {
      const field = openField(old)
      field.type(CODES["EAN-13"], 8)
      expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
    }
  })

  it("is none after what somebody typed, or after another", () => {
    for (const [before, gap] of [
      ["99", 200],
      [CODES["UPC-A"], 8],
    ] as const) {
      const field = openField("OLD-1")
      field.type(before, gap)
      field.type("7", 900)
      field.type("730001000015", 8)
      expect(field.read()).toEqual({ kind: "unsure", text: "OLD-1" })
    }
  })

  it("is none when the caret moved inside it", () => {
    const field = openField("OLD-1", 5, 5)
    field.type("7730001", 8)
    field.input.selectionStart = field.input.selectionEnd = 2
    field.type("000015", 8)
    expect(field.read()).toEqual({ kind: "unsure", text: "OLD-1" })
  })

  it.each(["ArrowLeft", "End", "Backspace", "Delete"])(
    "is none when somebody presses %s inside it",
    (key) => {
      const field = openField("OLD-1", 5, 5)
      field.type("7730001", 8)
      field.press(key, 8)
      field.type("000015", 8)
      expect(field.read()).toEqual({ kind: "unsure", text: "OLD-1" })
    }
  )

  it("is all of it when somebody clicks into it before they save", () => {
    const field = openField("OLD-1", 5, 5)
    field.type(CODES["EAN-13"], 8)
    field.input.selectionStart = 0
    expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
  })

  it("replaces one that somebody corrected", () => {
    const field = openField()
    field.type(CODES["UPC-A"], 8)
    field.press("Backspace", 900)
    field.type(CODES["EAN-13"], 900)
    expect(field.read().kind).toBe("typed")
    field.entry.clear()
    field.type(CODES["EAN-8"], 8)
    expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-8"] })
  })
})

describe("typing", () => {
  it.each([50, 90, 200])("%i ms a key is typing", (gap) => {
    const field = openField("OLD-1", 5, 5)
    field.type("7730001000015", gap)
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("four or five quick keys is typing", () => {
    for (const keys of ["1234", "12345"]) {
      const field = openField("OLD-1", 5, 5)
      field.type(keys, 30)
      expect(field.read()).toEqual({ kind: "typed" })
    }
  })

  it("with some quick keys in it is typing", () => {
    const field = openField("OLD-1", 5, 5)
    field.type("77", 180)
    field.type("3000", 30)
    field.type("1000", 140)
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is a paste, however quick its two keys", () => {
    const field = openField("OLD-1", 5, 5)
    field.press("Control", 300)
    field.press("v", 20)
    field.write("-7730001000015")
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is quick keys that write next to nothing", () => {
    const field = openField("OLD-1", 5, 5)
    for (let i = 0; i < 8; i++) {
      field.press("Shift", 20)
    }
    expect(field.read()).toEqual({ kind: "typed" })
    field.type("7", 20)
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is what the mouse pastes over a scan", () => {
    const field = openField("OLD-1", 5, 5)
    field.type(CODES["EAN-13"], 8)
    field.input.selectionStart = 0
    field.write("CAJA-7")
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is a key held down", () => {
    const field = openField()
    field.type("7", 100)
    for (let i = 0; i < 20; i++) {
      field.press("7", 30, { repeat: true })
      field.write("7")
    }
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is what somebody corrects in a scan", () => {
    const field = openField()
    field.type("7730001000015", 8)
    field.press("Backspace", 900)
    field.input.value = "773000100001"
    field.input.selectionStart = field.input.selectionEnd = 12
    field.type("8", 300)
    expect(field.read()).toEqual({ kind: "typed" })
  })
})
