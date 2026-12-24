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
      : reading
  }
  const backspace = (gap: number) => {
    press("Backspace", gap)
    const { value, selectionStart: from, selectionEnd: to } = input
    const at = from === to ? Math.max(0, from - 1) : from
    input.value = value.slice(0, at) + value.slice(to)
    input.selectionStart = input.selectionEnd = at
    entry.input(input)
  }

  return { input, entry, press, write, type, read, backspace }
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
              stall < 500 ? { kind: "scan", code } : { kind: "unsure" }
            )
          }
        }
      }
    )

    it.each(PLACES)(
      "is not ended by a key that writes nothing, nor cut by one written later, in %s",
      (_place, start) => {
        for (let at = 0; at <= code.length; at++) {
          for (const keys of ["Control ]", "F8", "Shift"]) {
            const field = openField(...start)
            field.type(code.slice(0, at), 8)
            for (const key of keys.split(" ")) {
              field.press(key, 8, { ctrlKey: keys.startsWith("Control") })
            }
            field.type(code.slice(at), 8)
            expect(field.read()).toEqual({ kind: "scan", code })
          }

          // Alt and the character's number: written as Alt goes up.
          const field = openField(...start)
          field.type(code.slice(0, at), 8)
          for (const key of ["Alt", "0", "2", "3", "3"]) {
            field.press(key, 8, { altKey: true })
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

  describe("after a pause", () => {
    const PAUSES = [500, 900, 4000, 60000]
    const SCANNED = Object.entries(CODES)

    /** Reads a scan that comes some time after `begin`. */
    const readAfter = (
      code: string,
      pause: number,
      start: Parameters<typeof openField>,
      begin: (field: ReturnType<typeof openField>) => void
    ) => {
      const field = openField(...start)
      begin(field)
      field.type(code[0], pause)
      field.type(code.slice(1), 8)
      return field.read()
    }

    it.each(SCANNED)("replaces what somebody typed, for a %s", (_n, code) => {
      for (const typed of ["7730", "77301", "77301234", "7730123456783"]) {
        for (const gap of [60, 120, 250, 450]) {
          for (const pause of PAUSES) {
            for (const start of SELECTED_OR_PLACED) {
              expect(
                readAfter(code, pause, start, ({ type }) => type(typed, gap))
              ).toEqual({ kind: "scan", code })
            }
          }
        }
      }
    })

    it.each(SCANNED)("replaces what somebody pasted, for a %s", (_n, code) => {
      expect(
        readAfter(code, 900, ["OLD-1"], ({ press, write }) => {
          press("v", 300, { ctrlKey: true })
          write("7730123456783")
        })
      ).toEqual({ kind: "scan", code })
    })

    it("replaces another whole barcode", () => {
      const whole = SCANNED.slice(0, 4).map(([, code]) => code)
      for (const first of whole) {
        for (const code of whole) {
          expect(
            readAfter(code, 900, ["OLD-1"], ({ type }) => type(first, 8))
          ).toEqual({ kind: "scan", code })
        }
      }
    })

    // It looks the same as one scan the scanner stalled in.
    it.each([
      ["a digit", ({ type }) => type("5", 200)],
      [
        "a corrected digit",
        (field) => (field.backspace(200), field.type("5", 200)),
      ],
      ["a code of somebody's own", ({ type }) => type("CAJA-0007", 8)],
      [
        "a barcode beside an old one",
        (f) => ((f.input.selectionStart = 5), f.type("73513537", 8)),
      ],
    ] as [string, (field: ReturnType<typeof openField>) => void][])(
      "is unsure after %s",
      (_what, begin) => {
        expect(readAfter(CODES["EAN-13"], 900, ["OLD-1"], begin)).toEqual({
          kind: "unsure",
        })
      }
    )

    it("is unsure after a whole barcode when it isn't one itself", () => {
      for (const code of ["7730001", "73513530", "CAJA-0007"]) {
        expect(
          readAfter(code, 900, ["OLD-1"], ({ type }) => type("73513537", 8))
        ).toEqual({ kind: "unsure" })
      }
    })

    it("is unsure after a digit that makes the old code a whole barcode", () => {
      expect(
        readAfter(CODES["EAN-13"], 900, ["7351353", 7, 7], ({ type }) =>
          type("7", 200)
        )
      ).toEqual({ kind: "unsure" })
    })

    it("is unsure when it stalls itself, after what somebody typed", () => {
      const code = CODES["EAN-13"]
      for (let at = 1; at < code.length; at++) {
        const field = openField("OLD-1")
        field.type("773012", 150)
        field.type(code[0], 900)
        field.type(code.slice(1, at), 8)
        field.type(code[at], 700)
        field.type(code.slice(at + 1), 8)
        expect(field.read()).toEqual({ kind: "unsure" })
      }
    })
  })

  it.each(Object.entries(CODES))(
    "is all of it or none with two or three stalls, for a %s",
    (_name, code) => {
      const STOPS = [90, 490, 510, 620, 3000]
      const read = (stalls: Map<number, number>) => {
        const field = openField("OLD-1")
        ;[...code].forEach((char, i) => field.type(char, stalls.get(i) ?? 8))
        return field.read()
      }
      for (let a = 1; a < code.length; a++) {
        for (let b = a + 1; b < code.length; b++) {
          for (const first of STOPS) {
            for (const second of STOPS) {
              const stalls = new Map([
                [a, first],
                [b, second],
              ])
              const isWhole = first < 500 && second < 500
              expect(read(stalls)).toEqual(
                isWhole ? { kind: "scan", code } : { kind: "unsure" }
              )
              if (code.length > 8 && b + 1 < code.length) {
                stalls.set(b + 1, 600)
                expect(read(stalls)).toEqual({ kind: "unsure" })
              }
            }
          }
        }
      }
    }
  )

  it("is none when the caret moved inside it", () => {
    const field = openField("OLD-1", 5, 5)
    field.type("7730001", 8)
    field.input.selectionStart = field.input.selectionEnd = 2
    field.type("000015", 8)
    expect(field.read()).toEqual({ kind: "unsure" })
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
        press("Control", 90, { ctrlKey: true })
        press("a", 40, { ctrlKey: true })
        input.selectionStart = 0
        input.selectionEnd = input.value.length
      },
    ],
    [
      "Backspace, some times",
      ({ backspace }) => [1, 2, 3, 4, 5, 6].forEach(() => backspace(120)),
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
            expect(field.read()).toEqual({ kind: "unsure" })
          }
        }
      }
    })
  })

  it("is none when somebody types while the scanner stalls", () => {
    for (const [name, code] of Object.entries(CODES)) {
      for (let at = 2; at < code.length; at++) {
        const field = openField("OLD-1")
        field.type(code.slice(0, at), 8)
        field.type("1", 3000)
        field.type("234", 200)
        field.type(code[at], 900)
        field.type(code.slice(at + 1), 8)
        expect([name, at, field.read()]).toEqual([name, at, { kind: "unsure" }])
      }
    }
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
      expect(field.entry.read()).toEqual({ kind: "unsure" })
    }
  })

  it("is none when half of it went to another field with no pause", () => {
    const field = openField("OLD-1")
    const other = { value: "", selectionStart: 0, selectionEnd: 0 }
    field.type("7730001", 8)
    for (const [i, key] of [..."000015"].entries()) {
      field.entry.press({ key, timeStamp: 1200 + i * 8, repeat: false }, other)
      other.value += key
      other.selectionStart = other.selectionEnd = i + 1
      field.entry.input(other)
    }
    expect(field.entry.read()).toEqual({ kind: "unsure" })
  })

  it("is none when a character of it was taken out with no pause", () => {
    const field = openField("OLD-1")
    field.type("7730001", 8)
    field.backspace(60)
    field.type("000015", 8)
    expect(field.read()).toEqual({ kind: "unsure" })
  })

  it("is none when its start stalled some times before a long stall", () => {
    const code = CODES["Code 128"]
    const field = openField("OLD-1")
    ;[...code.slice(0, 14)].forEach((char, i) =>
      field.type(char, [3, 6, 9].includes(i) ? 200 : 8)
    )
    field.type(code[14], 900)
    field.type(code.slice(15), 8)
    expect(field.read()).toEqual({ kind: "unsure" })
  })

  it("is whole when a key that writes nothing comes after a click", () => {
    const field = openField("OLD-1")
    field.type(CODES["EAN-13"], 8)
    field.input.selectionStart = field.input.selectionEnd = 3
    field.press("End", 900)
    expect(field.read()).toEqual({ kind: "scan", code: CODES["EAN-13"] })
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
        field.backspace(150)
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
    field.press("Control", 300, { ctrlKey: true })
    field.press("v", 20, { ctrlKey: true })
    field.write("-7730001000015")
    expect(field.read()).toEqual({ kind: "typed" })
  })

  it("one key at a time, however slowly, is typing", () => {
    for (const gap of [600, 1200, 5000]) {
      const field = openField("OLD-1", 5, 5)
      field.type("7730001000015", gap)
      expect(field.read()).toEqual({ kind: "typed" })
    }
  })

  it("with pauses, and a digit put right, is typing", () => {
    const field = openField("OLD-1")
    field.type("773000", 140)
    field.type("1", 1500)
    field.type("0000", 140)
    field.backspace(300)
    field.type("1", 200)
    field.type("5", 700)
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

  it("is the end of a scan that began before the field was there", () => {
    for (const gap of [8, 90, 600, 3000]) {
      const field = openField()
      field.entry.cut()
      field.type("1000015", gap)
      expect(field.read()).toEqual({ kind: "unsure" })
      field.entry.clear()
      expect(field.read()).toEqual({ kind: "typed" })
    }
  })

  it("is the end of a slow scan that began before it, with a stall in it", () => {
    for (const stall of [490, 600, 3000]) {
      const field = openField()
      field.entry.cut()
      field.type("0001", 90)
      field.type("0", stall)
      field.type("15", 90)
      expect(field.read()).toEqual({ kind: "unsure" })
    }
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
