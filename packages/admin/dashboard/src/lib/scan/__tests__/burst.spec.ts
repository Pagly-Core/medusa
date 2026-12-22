import { describe, expect, it } from "vitest"

import { ScanKey, createBurst } from "../burst"

const EAN = "7730001000015"

/** Presses keys `gap` ms apart and gives every code that came of them. */
const press = (
  keys: (string | Partial<ScanKey>)[],
  gap: number,
  burst = createBurst(),
  from = 1000
) =>
  keys.flatMap((key, index) => {
    const step = burst.push({
      key: "",
      timeStamp: from + index * gap,
      ...(typeof key === "string" ? { key } : key),
    })
    return step.kind === "code" ? [step.code] : []
  })

describe("a scanner's burst", () => {
  it.each(["Enter", "Tab"])("is a code when it ends in %s", (end) => {
    expect(press([...EAN, end], 8)).toEqual([EAN])
  })

  it("is keys under 50 ms apart: at 50 it is a person", () => {
    expect(press([...EAN, "Enter"], 0)).toEqual([EAN])
    expect(press([...EAN, "Enter"], 49)).toEqual([EAN])
    expect(press([...EAN, "Enter"], 50)).toEqual([])
  })

  it("has at least 4 characters", () => {
    expect(press([..."773", "Enter"], 5)).toEqual([])
    expect(press([..."7730", "Enter"], 5)).toEqual(["7730"])
  })

  it("leaves out what was typed by hand just before", () => {
    const burst = createBurst()
    press(["9", "9"], 200, burst, 0)
    expect(press([...EAN, "Enter"], 5, burst)).toEqual([EAN])
  })

  it.each([1, 4, 9, 12, 13])(
    "is whole when the scanner stalls after %i of its keys",
    (at) => {
      for (const stall of [70, 200, 480]) {
        const burst = createBurst()
        const end = 1000 + at * 5
        expect([
          ...press([...EAN.slice(0, at)], 5, burst),
          ...press([...EAN.slice(at), "Enter"], 5, burst, end + stall),
        ]).toEqual([EAN])
      }
    }
  )

  it("goes on over the Shift a scanner holds for its capitals", () => {
    const keys = ["Shift", "T", "Shift", "A", "Z", "-", "1", "Enter"]
    expect(press(keys, 4)).toEqual(["TAZ-1"])
  })

  it("reads two scans in a row as two, and a second Enter as nothing", () => {
    expect(press([...EAN, "Enter", "Enter", ...EAN, "Enter"], 6)).toEqual([
      EAN,
      EAN,
    ])
  })

  it.each([{ ctrlKey: true }, { repeat: true }, { isComposing: true }])(
    "is not a shortcut, a key held down or a word being composed (%o)",
    (held) => {
      expect(press([..."7730", { key: "0", ...held }, "Enter"], 5)).toEqual([])
    }
  )

  it("takes the characters typed with AltGr", () => {
    const at: Partial<ScanKey> = {
      key: "@",
      ctrlKey: true,
      altKey: true,
      getModifierState: (name) => name === "AltGraph",
    }
    expect(press([..."AB", at, "1", "Enter"], 5)).toEqual(["AB@1"])
  })
})
