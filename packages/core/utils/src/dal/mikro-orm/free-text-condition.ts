/**
 * How a typed word is looked for in a column: anywhere in it, without
 * minding capitals or accents, so "lampara" finds "Lámpara" and "Núñez"
 * finds "Nunez".
 *
 * It is a pattern of letters ("l[aáàâ…]mp…") and not a function on the
 * column. The proxy in front of the shared database lets only listed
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
 * The longest word that forgives accents: a pattern costs more than `ilike`
 * from some 150 letters on, and grows fast. A longer one (a web address)
 * matches as it is typed.
 */
const MAX_FORGIVING_LETTERS = 100

/** Every accent that may be stored apart from its letter. */
const MARKS = "\u0300-\u036f"

/** A letter without its accents, in lower case. */
const plain = (letter: string) =>
  letter
    .normalize("NFD")
    .replace(new RegExp(`[${MARKS}]`, "g"), "")
    .toLowerCase()

/**
 * The accented forms of each letter from a to z, from Latin-1 and Latin
 * Extended-A. Both capitals are in it, so the match does not depend on the
 * locale of the database.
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

  return accented
    ? `[${base}${accented}][${MARKS}]*`
    : letter.replace(/[\\^$.|?*+()[\]{}]/, "\\$&")
}

/** The condition a word becomes, for one column. */
export const writtenLike = (
  word: string,
  { forgiving = true }: { forgiving?: boolean } = {}
): { $re: string } | { $ilike: string } => {
  const letters = [...word.normalize("NFC")]

  return forgiving && letters.length <= MAX_FORGIVING_LETTERS
    ? { $re: `(?i)${letters.map(patternOf).join("")}` }
    : { $ilike: `%${word}%` }
}
