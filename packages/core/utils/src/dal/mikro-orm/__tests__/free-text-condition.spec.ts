import {
  MAX_FORGIVING_LETTERS,
  MAX_FORGIVING_WORDS,
  writtenLike,
} from "../free-text-condition"

/** Reads a condition as Postgres does: "(?i)" is its flag for no capitals. */
const finds = (typed: string, stored: string) => {
  const [{ $re }] = writtenLike([typed]) as { $re: string }[]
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

  it("finds a word typed as it is stored, whatever its letters", () => {
    for (const word of ["Kovač", "Wałęsa", "Győr", "Nguyễn", "Иван", "東京"]) {
      expect([word, finds(word, word)]).toEqual([word, true])
    }
    expect(finds("kovac", "Kovač")).toBe(true)
    expect(finds("NGUYỄN", "Nguyễn")).toBe(true)
  })

  it("has both capitals of an accented letter, whatever the database's locale", () => {
    const [{ $re }] = writtenLike(["n"]) as { $re: string }[]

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

  it("gives each word its own condition", () => {
    expect(writtenLike(["mil", "(x3)"])).toEqual([
      { $re: expect.stringMatching(/^\(\?i\)m\[i/) },
      { $re: "(?i)\\(x3\\)" },
    ])
  })

  it("matches as typed a search longer than any", () => {
    const letters = "á".repeat(MAX_FORGIVING_LETTERS)

    expect(writtenLike([letters])).toEqual([{ $re: expect.any(String) }])
    expect(writtenLike([letters, "é"])).toEqual([
      { $ilike: `%${letters}%` },
      { $ilike: "%é%" },
    ])
  })

  it("matches as typed more words than Postgres keeps patterns for", () => {
    const words = Array(MAX_FORGIVING_WORDS).fill("té")

    expect(writtenLike(words)).toEqual(
      words.map(() => ({ $re: expect.any(String) }))
    )
    expect(writtenLike([...words, "té"])).toEqual(
      [...words, "té"].map(() => ({ $ilike: "%té%" }))
    )
  })
})
