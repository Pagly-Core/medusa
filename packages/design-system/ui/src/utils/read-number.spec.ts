import {
  findUnread,
  isUnread,
  numberProblem,
  readForForm,
  readNumber,
  writeNumber,
} from "./read-number"

const LANGUAGES = (
  "ar bg bs cs de de-CH el en en-GB en-IN es es-UY fa fi fr fr-CH he hi hr hu id it ja ko lt mk mn nl pl " +
  "pt-BR pt-PT ro ru sv th tr uk vi zh-CN zh-TW"
).split(" ")

const read = (text: string, options = {}) => {
  const reading = readNumber(text, options)
  return reading.kind === "number"
    ? reading.value
    : reading.kind === "refused"
    ? reading.why
    : ""
}

describe("readNumber", () => {
  it.each([
    // Two decimals: money.
    ["1.000", { decimals: 2 }, "1000"],
    ["1,000", { decimals: 2 }, "1000"],
    ["1.000.000", { decimals: 2 }, "1000000"],
    ["1,000.50", { decimals: 2 }, "1000.5"],
    ["1.000,50", { decimals: 2 }, "1000.5"],
    ["0.125", { decimals: 2 }, "decimals"],
    ["0,5", { decimals: 2 }, "0.5"],
    ["1000.000", { decimals: 2 }, "1000"],
    ["1234.567", { decimals: 2 }, "decimals"],
    ["12,34,567.50", { decimals: 2 }, "1234567.5"],
    ["1'234.50", { decimals: 2 }, "1234.5"],
    ["1.000 000", { decimals: 2 }, "unreadable"],
    ["1.000\n2.000", { decimals: 2 }, "unreadable"],
    ["007,5", { decimals: 2 }, "7.5"],
    ["-0", { decimals: 2 }, "0"],
    ["--5", { decimals: 2 }, "unreadable"],
    ["-", { decimals: 2 }, "unreadable"],
    [".", { decimals: 2 }, "unreadable"],
    ["", { decimals: 2 }, ""],
    ["  ", { decimals: 2 }, ""],
    ["100k", { decimals: 2 }, "unreadable"],
    // None: pesos of Chile, units.
    ["1.000", { decimals: 0 }, "1000"],
    ["1,5", { decimals: 0 }, "decimals"],
    ["3,00", { decimals: 0 }, "3"],
    // Three or more: dinars, weights, exchange rates.
    ["1.250", { decimals: 3 }, "unclear"],
    ["1.2500", { decimals: 3 }, "1.25"],
    ["0.125", { decimals: 3 }, "0.125"],
    ["1.000.000", { decimals: 3 }, "1000000"],
    ["40,125", { decimals: 6 }, "unclear"],
    ["40,1250", { decimals: 6 }, "40.125"],
    ["1250,125", { decimals: 6 }, "1250.125"],
    // One of the two doesn't fit the field.
    ["10.125", { decimals: 4, max: 100 }, "10.125"],
    ["10.5", { decimals: 4, max: 100 }, "10.5"],
    ["1.250", { decimals: 3, min: 100 }, "1250"],
    ["500.000", { decimals: 4, max: 100 }, "max"],
    // A whole number isn't made small to fit.
    ["1.000", { decimals: 0, max: 50 }, "max"],
    ["-1", { decimals: 0, min: 0 }, "min"],
    ["US$ 1,000.50", { signs: ["$", "US$"] }, "1000.5"],
    ["Rs.500", { signs: ["Rs"] }, "500"],
    ["$.50", { signs: ["$"] }, "0.5"],
    ["10,5 %", { signs: ["%"] }, "10.5"],
    ["$ 5 $", { signs: ["$"] }, "unreadable"],
  ])("%j in %j is %s", (text, options, given) => {
    expect(read(text, options)).toBe(given)
  })
})

describe("writeNumber", () => {
  const NUMBERS = [
    0, 0.5, 0.125, 1, 1.125, 1.5, 9.99, 10.125, 100, 999, 999.125, 1000,
    1000.125, 1250, 1386.5, 12345.678, 100000, 1234567.891, -1, -1250.5, 1e-4,
  ]

  it.each(LANGUAGES)("is read back the same in %s", (language) => {
    for (const decimals of [0, 2, 3, 4, 6]) {
      for (const group of [true, false]) {
        for (const number of NUMBERS) {
          const kept = Number(number.toFixed(decimals))
          const text = writeNumber(number, language, {
            decimals,
            scale: decimals,
            group,
          })
          expect(
            [text, Number(read(text, { decimals }))],
            `${number} with ${decimals} decimals`
          ).toEqual([text, kept === 0 ? 0 : kept])
        }
      }
    }
  })

  it("writes any number of decimals as they are", () => {
    expect(writeNumber(0.1, "es", { decimals: Infinity })).toBe("0,1")
  })
})

describe("a text that can't be read", () => {
  it("is kept, is no number and isn't empty", () => {
    const kept = readForForm("1.250", { decimals: 3 })

    expect(isUnread(kept)).toBe(true)
    expect(kept).toBeTruthy()
    expect(Number(kept)).toBeNaN()
    expect(parseFloat(kept)).toBeNaN()
    expect(readForForm(" ")).toBe("")
    expect(readForForm("1.250")).toBe("1250")
  })

  it("is found wherever a form has it", () => {
    const kept = readForForm("1.250", { decimals: 3 })

    expect(
      findUnread({
        title: "NaN",
        when: new Date(),
        rows: [{ price: "1" }, { price: kept, tax: { value: kept } }],
      })
    ).toEqual([
      { path: "rows.1.price", text: "1.250" },
      { path: "rows.1.tax.value", text: "1.250" },
    ])
  })

  it("has a reason in the admin's language, English for the ones without words", () => {
    expect(numberProblem("abc", "es")).toBe(
      "Escribí solo el número, como 1.250,50."
    )
    expect(numberProblem("abc", "pt-BR", { decimals: 0 })).toBe(
      "Escreva só o número, como 1.250."
    )
    expect(numberProblem("0.125", "fr")).toBe("Use up to 2 decimals.")
    expect(numberProblem("150", "en", { max: 100 })).toBe(
      "It can't be more than 100."
    )
    expect(numberProblem("1.250", "es")).toBeUndefined()
  })
})
