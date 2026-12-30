/**
 * How the words of a search are looked for in a column: each anywhere in it,
 * without minding capitals or accents, so "lampara" finds "Lámpara" and
 * "Núñez" finds "Nunez".
 *
 * A word becomes a pattern of letters ("l[aáàâ…]mp…") and not a function on
 * the column. The proxy in front of the shared database lets only listed
 * functions through (neither `unaccent` nor `translate`) but any operator, it
 * needs no extension, index or migration, and over 50,000 products it takes
 * about half the time `ilike` did, where `translate(lower(…))` took ten
 * times as long.
 */

/**
 * The most words of one search that forgive accents. Postgres keeps 32
 * compiled patterns per connection: past that, it compiles them again on
 * every row. A longer search matches its words as they are typed.
 */
export const MAX_FORGIVING_WORDS = 24

/**
 * The most letters of one search that forgive accents. A pattern costs more
 * than `ilike` from some 150 letters on, grows fast, and is written in the
 * query once per column. A longer search (a web address, a whole
 * description) matches as it is typed.
 */
export const MAX_FORGIVING_LETTERS = 100

/** Every accent that may be stored apart from its letter. */
const MARKS = "\u0300-\u036f"

/** A letter without its accents, in lower case. */
const plain = (letter: string) =>
  letter
    .normalize("NFD")
    .replace(new RegExp(`[${MARKS}]`, "g"), "")
    .toLowerCase()

/**
 * The accented forms of each letter in the languages of Europe (Latin-1 and
 * Latin Extended-A). Both capitals are in it, so the match does not depend
 * on the locale of the database.
 */
const ACCENTED = new Map<string, string>()

for (let code = 0xc0; code <= 0x17f; code++) {
  const letter = String.fromCharCode(code)
  const base = plain(letter)

  if (/^[a-z]$/.test(base)) {
    ACCENTED.set(base, (ACCENTED.get(base) ?? "") + letter)
  }
}

const patternOf = (letter: string) => {
  const base = plain(letter)
  const accented = ACCENTED.get(base)

  if (!accented) {
    return letter.replace(/[\\^$.|?*+()[\]{}]/, "\\$&")
  }

  // The letter as typed too: one from further away ("ễ") finds itself.
  const forms = new Set(
    base + accented + letter.toLowerCase() + letter.toUpperCase()
  )

  return `[${[...forms].join("")}][${MARKS}]*`
}

/** The condition each word of a search becomes, for one column. */
export const writtenLike = (
  words: string[]
): ({ $re: string } | { $ilike: string })[] => {
  const spelled = words.map((word) => [...word.normalize("NFC")])
  const forgiving =
    words.length <= MAX_FORGIVING_WORDS &&
    spelled.flat().length <= MAX_FORGIVING_LETTERS

  return spelled.map((letters, index) =>
    forgiving
      ? { $re: `(?i)${letters.map(patternOf).join("")}` }
      : { $ilike: `%${words[index]}%` }
  )
}
