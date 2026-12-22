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

  const read = () => {
    const reading = entry.read()
    return reading.kind === "scan"
      ? { kind: "scan", code: reading.code }
      : reading.kind === "unsure"
      ? { kind: "unsure", text: reading.texts.get(input) }
      : reading
  }

  return { input, entry, press, write, type, read }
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

const SELECTED_OR_PLACED: Parameters<typeof openField>[] = [
  ["OLD-1"],
  ["OLD-1", 5, 5],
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

  /** What somebody does to the field while the scanner stalls. */
  const BREAKS: [string, (field: ReturnType<typeof openField>) => void][] = [
    ["a click that selects it all", ({ input }) => (input.selectionStart = 0)],
    [
      "a click at its start, or Home",
      ({ input }) => (input.selectionStart = input.selectionEnd = 0),
    ],
    [
      "Ctrl+A",
      ({ input, press }) => {
        press("Control", 90)
        press("a", 40)
        input.selectionStart = 0
        input.selectionEnd = input.value.length
      },
    ],
    [
      "Backspace, some times",
      ({ input, entry, press }) => {
        for (let i = 0; i < 6; i++) {
          press("Backspace", 120)
          const at = Math.max(0, input.selectionStart - 1)
          input.value =
            input.value.slice(0, at) + input.value.slice(input.selectionStart)
          input.selectionStart = input.selectionEnd = at
          entry.input(input)
        }
      },
    ],
  ]

  describe.each(BREAKS)("with %s in it", (_break, act) => {
    it.each(Object.entries(CODES))("is none, for a %s", (_name, code) => {
      for (const start of SELECTED_OR_PLACED) {
        for (const pause of [8, 499, 600, 3000, 60000]) {
          for (let at = 1; at < code.length; at++) {
            const field = openField(...start)
            field.type(code.slice(0, at), 8)
            act(field)
            field.type(code[at], pause)
            field.type(code.slice(at + 1), 8)
            expect(field.read()).toEqual({ kind: "unsure", text: "OLD-1" })
          }
        }
      }
    })
  })

  it("is none when half of it went to another field", () => {
    for (let at = 1; at < 13; at++) {
      const field = openField("OLD-1")
      const other = { value: "OLD-2", selectionStart: 0, selectionEnd: 5 }
      field.type(CODES["EAN-13"].slice(0, at), 8)
      for (const [i, key] of [...CODES["EAN-13"].slice(at)].entries()) {
        const timeStamp = 5000 + i * 8
        field.entry.press({ key, timeStamp, repeat: false }, other)
        other.value = other.value.slice(0, i) + key
        other.selectionStart = other.selectionEnd = i + 1
        field.entry.input(other)
      }
      const reading = field.entry.read()
      expect(reading.kind === "unsure" && [...reading.texts.values()]).toEqual([
        "OLD-1",
        "OLD-2",
      ])
    }
  })

  it("is whole after a key that moved the caret", () => {
    const field = openField("OLD-1")
    field.press("ArrowRight", 100)
    field.input.selectionStart = 5
    field.type(CODES["EAN-13"], 8)
    expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
  })

  it("is whole over a code somebody deleted first", () => {
    for (const start of SELECTED_OR_PLACED) {
      const field = openField(...start)
      while (field.input.value) {
        field.press("Backspace", 150)
        const { selectionStart: from, selectionEnd: to, value } = field.input
        field.input.value =
          from === to ? value.slice(0, from - 1) : value.slice(to)
        field.input.selectionStart = field.input.selectionEnd =
          field.input.value.length
        field.entry.input(field.input)
      }
      field.type(CODES["EAN-13"][0], 900)
      field.type(CODES["EAN-13"].slice(1), 8)
      expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
    }
  })

  it.each(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"])(
    "is whole however long before it %s was pressed",
    (key) => {
      for (const start of SELECTED_OR_PLACED) {
        const field = openField(...start)
        field.press(key, 100)
        field.type(CODES["EAN-13"][0], 2000)
        field.type(CODES["EAN-13"].slice(1), 8)
        expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
      }
    }
  )

  it("is all of it when somebody clicks into it before they save", () => {
    const field = openField("OLD-1", 5, 5)
    field.type(CODES["EAN-13"], 8)
    field.input.selectionStart = 0
    expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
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

  it("in capitals, with Shift close before each, is typing", () => {
    const field = openField("OLD-1", 5, 5)
    for (const char of "AZULXL") {
      field.press("Shift", 80)
      field.press(char, 35)
      field.write(char)
    }
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is quick keys that write only spaces", () => {
    const field = openField("OLD-1", 5, 5)
    field.type("        ", 20)
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("is what somebody typed in one field, before a scan in another", () => {
    const field = openField("OLD-1")
    field.type("CAJA-7", 150)
    const other = { value: "", selectionStart: 0, selectionEnd: 0 }
    for (const [i, key] of [...CODES["EAN-13"]].entries()) {
      const timeStamp = 9000 + i * 8
      field.entry.press({ key, timeStamp, repeat: false }, other)
      other.value += key
      other.selectionStart = other.selectionEnd = i + 1
      field.entry.input(other)
    }
    expect(field.entry.read()).toEqual({
      kind: "scan",
      input: other,
      code: CODES["EAN-13"],
    })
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
})
