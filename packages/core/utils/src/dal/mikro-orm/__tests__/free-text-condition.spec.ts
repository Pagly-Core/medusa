import { writtenLike } from "../free-text-condition"

/** Reads a condition as Postgres does: "(?i)" is its flag for no capitals. */
const finds = (typed: string, stored: string) => {
  const { $re } = writtenLike(typed) as { $re: string }
  expect($re.startsWith("(?i)")).toBe(true)
  return new RegExp($re.slice("(?i)".length), "i").test(stored)
}

describe("writtenLike", () => {
  it.each([
    ["lampara", "Lámpara de pie"],
    ["lámpara", "LAMPARA"],
    ["LAMPARA", "lámpara"],
    ["géoda", "Geoda"],
    ["Nunez", "Núñez"],
    ["NUÑEZ", "Nunez"],
    ["Itaú", "ITAU15"],
    ["coracao", "Coração"],
    ["pinguino", "Pingüino"],
  ])("finds %s in %s", (typed, stored) => {
    expect(finds(typed, stored)).toBe(true)
  })

  it("finds letters whose accent is stored apart, and typed apart", () => {
    // How a Mac names its files.
    expect(finds("lampara", "la\u0301mpara")).toBe(true)
    expect(finds("nunez", "Nu\u0301n\u0303ez")).toBe(true)
    expect(finds("la\u0301mpara", "lámpara")).toBe(true)
  })

  it("has both capitals of an accented letter, whatever the database's locale", () => {
    const { $re } = writtenLike("n") as { $re: string }

    expect($re).toContain("ñ")
    expect($re).toContain("Ñ")
  })

  it("tells other letters apart", () => {
    expect(finds("mesa", "misa")).toBe(false)
    expect(finds("caño", "cabo")).toBe(false)
    // The mark is part of the letter in other alphabets.
    expect(finds("й", "и")).toBe(false)
    expect(finds("й", "й")).toBe(true)
  })

  it("takes signs as they are typed", () => {
    for (const sign of "\\^$.|?*+()[]{}%_-#/&") {
      expect([sign, finds(sign, `a${sign}b`)]).toEqual([sign, true])
      expect([sign, finds(sign, "abc 123")]).toEqual([sign, false])
    }
    expect(finds("100%", "1000")).toBe(false)
  })

  it("matches as typed a word far longer than any", () => {
    const typed = "á".repeat(101)

    expect(writtenLike(typed)).toEqual({ $ilike: `%${typed}%` })
    expect(writtenLike("á".repeat(100))).toHaveProperty("$re")
  })
})
