/**
 * Pagly: how a number that a person typed or pasted is read. The one reader of
 * the admin's money, percentage and quantity fields, in the dashboard and in
 * the plugins. Neither the admin's language nor the browser's decides:
 *
 * - Three digits after a separator are thousands: "1.000" and "1,000".
 * - Any other count is decimals: "12.34", "0,5", "1000,5".
 * - With both separators, the last one is the decimal mark: "1.000,50".
 * - A field that takes three decimals can't tell "1.250" from 1250: it is
 *   refused, with the two things it could be, unless only one fits the field.
 *
 * What can't be read is never made into some other number.
 */
export type NumberFieldOptions = {
  /** The most decimals it takes: 0 for a whole number. */
  decimals?: number
  min?: number
  max?: number
  /** What may be written beside it: a currency's sign and code, "%", "kg". */
  signs?: string[]
}

export type NumberRefusal =
  /** The two numbers it could be. */
  | { why: "unclear"; readings: [string, string] }
  | { why: "decimals"; decimals: number }
  | { why: "min"; min: number }
  | { why: "max"; max: number }
  | { why: "unreadable" }

/** `value` always takes "." as its decimal mark, and nothing else: `Number(value)` reads it. */
export type NumberReading =
  | { kind: "empty" }
  | { kind: "number"; value: string }
  | ({ kind: "refused" } & NumberRefusal)

const MINUS = /^[-\u2212\u2013]/
/** One kind of separator all along: "1.000.000", "1 000", "1'000". */
const GROUPED =
  /^[1-9]\d{0,2}([.,'\u2019 \u00a0\u2009\u202f])\d{3}(?:\1\d{3})*$/
/** As India writes them: "12,34,567". */
const LAKHS = /^[1-9]\d?(?:,\d{2})+,\d{3}$/

/** A whole number without its thousands marks, or null. */
const wholeOf = (text: string) => {
  if (/^\d+$/.test(text)) {
    return text
  }
  return GROUPED.test(text) || LAKHS.test(text) ? text.replace(/\D/g, "") : null
}

const numberOf = (whole: string, rest = "") => {
  const int = whole.replace(/^0+(?=\d)/, "")
  const decimals = rest.replace(/0+$/, "")
  return decimals ? `${int}.${decimals}` : int
}

/** The text without the minus and the sign written beside the number. */
const bare = (typed: string, signs: string[]) => {
  // Right-to-left languages write a mark nobody sees before the minus.
  let text = typed.replace(/[\u061c\u200e\u200f]/g, "").trim()
  let negative = false
  const known = signs
    .filter(Boolean)
    .map((sign) => sign.toLowerCase())
    .sort((a, b) => b.length - a.length)

  const takeMinus = () => {
    if (!negative && MINUS.test(text)) {
      negative = true
      text = text.slice(1).trim()
    }
  }
  takeMinus()
  const before = known.find((sign) => text.toLowerCase().startsWith(sign))
  if (before) {
    text = text.slice(before.length)
    // "Rs.500": the point is the sign's, not a decimal mark.
    if (/[\p{L}/]$/u.test(before)) {
      text = text.replace(/^\./, "")
    }
    text = text.trim()
    takeMinus()
  }
  const after = known.find((sign) => text.toLowerCase().endsWith(sign))
  if (after && !before) {
    text = text.slice(0, -after.length).trim()
  }

  return { text, negative }
}

export const readNumber = (
  typed: string,
  { decimals = 2, min, max, signs = [] }: NumberFieldOptions = {}
): NumberReading => {
  if (!typed.trim()) {
    return { kind: "empty" }
  }
  const { text, negative } = bare(typed, signs)
  if (!/^[\d.,'\u2019 \u00a0\u2009\u202f]+$/.test(text) || !/\d/.test(text)) {
    return { kind: "refused", why: "unreadable" }
  }

  const signed = (value: string) =>
    negative && Number(value) !== 0 ? `-${value}` : value
  const isUnder = (value: string) => min !== undefined && Number(value) < min
  const isOver = (value: string) => max !== undefined && Number(value) > max

  const grouped = wholeOf(text)
  const asWhole = grouped === null ? null : signed(numberOf(grouped))

  const [, head, tail] = /^([^]*)[.,](\d*)$/.exec(text) ?? []
  const before = head === "" && tail ? "0" : head && wholeOf(head)
  // "1.000.50" uses one mark for two things.
  const isMark = !!before && !head.includes(text[head.length])
  const asDecimal = isMark ? signed(numberOf(before, tail)) : null

  const given = (value: string): NumberReading => {
    if (isUnder(value)) {
      return { kind: "refused", why: "min", min: min! }
    }
    return isOver(value)
      ? { kind: "refused", why: "max", max: max! }
      : { kind: "number", value }
  }

  if (asWhole !== null && asDecimal !== null && decimals >= 3) {
    const possible = [asWhole, asDecimal].filter(
      (value) => !isUnder(value) && !isOver(value)
    )
    return possible.length === 2
      ? { kind: "refused", why: "unclear", readings: [asWhole, asDecimal] }
      : given(possible[0] ?? asWhole)
  }
  if (asWhole !== null) {
    return given(asWhole)
  }
  if (asDecimal === null) {
    return { kind: "refused", why: "unreadable" }
  }
  return (asDecimal.split(".")[1] ?? "").length > decimals
    ? { kind: "refused", why: "decimals", decimals }
    : given(asDecimal)
}

/**
 * A number the way a field shows it, in the admin's language, and always one
 * that `readNumber` reads back the same. That is why a field with three
 * decimals has no thousands marks, and writes 1.125 with one more zero.
 */
export const writeNumber = (
  value: string | number,
  locale: string,
  {
    decimals = 2,
    scale = 0,
    group = true,
  }: {
    decimals?: number
    /** The decimals it always shows: 2 writes 5 as "5,00". */
    scale?: number
    group?: boolean
  } = {}
) => {
  const number = Number(value)
  const shown = Math.min(decimals, 20)
  const isFine = decimals >= 3
  const rest = new Intl.NumberFormat("en", { maximumFractionDigits: shown })
    .format(number)
    .split(".")[1]
  const looksGrouped =
    isFine &&
    rest?.length === 3 &&
    Math.abs(number) >= 1 &&
    Math.abs(number) < 1000

  return new Intl.NumberFormat(locale, {
    // Always, or plain Spanish writes 1000 where it groups 10.000.
    useGrouping: (group && !isFine ? "always" : false) as unknown as boolean,
    numberingSystem: "latn",
    // Three where more are allowed would look like thousands too.
    minimumFractionDigits: looksGrouped
      ? 4
      : isFine && scale >= 3
      ? 0
      : Math.min(scale, shown),
    maximumFractionDigits: looksGrouped ? Math.max(shown, 4) : shown,
  } as Intl.NumberFormatOptions).format(number)
}

const UNREAD = "NaN:"

/**
 * What a form keeps of a text its field couldn't read. It is no number for
 * anything that takes one (`Number()` and `parseFloat()` give NaN), it isn't
 * empty either, and it says what was typed.
 */
export const asUnread = (typed: string) => `${UNREAD}${typed}`

export const isUnread = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith(UNREAD)

export const unreadText = (value: string) => value.slice(UNREAD.length)

/** What a form keeps of a text: "" for nothing, the number, or the text as unread. */
export const readForForm = (typed: string, options?: NumberFieldOptions) => {
  const reading = readNumber(typed, options)
  if (reading.kind === "empty") {
    return ""
  }
  return reading.kind === "number" ? reading.value : asUnread(typed)
}

/**
 * What a field's `onValueChange` gives, for a form that keeps numbers: null
 * for nothing. A text that wasn't read stays as `asUnread` left it, which is
 * no number, so whatever checks the form refuses it.
 */
export const numberForForm = (value: string | undefined): number | null =>
  value === undefined || value === ""
    ? null
    : isUnread(value)
    ? (value as unknown as number)
    : Number(value)

/** Every value in a form that its field couldn't read, by its path. */
export const findUnread = (
  values: unknown,
  path: string[] = []
): { path: string; text: string }[] => {
  if (isUnread(values)) {
    return [{ path: path.join("."), text: unreadText(values) }]
  }
  const isPlain =
    Array.isArray(values) ||
    (!!values &&
      typeof values === "object" &&
      Object.getPrototypeOf(values) === Object.prototype)

  return isPlain
    ? Object.entries(values as object).flatMap(([key, value]) =>
        findUnread(value, [...path, key])
      )
    : []
}

type Words = {
  unclear: (one: string, other: string) => string
  whole: string
  decimals: (most: number) => string
  min: (min: string) => string
  max: (max: string) => string
  unreadable: (example: string) => string
}

const WORDS: Record<string, Words> = {
  en: {
    unclear: (one, other) =>
      `Is it ${one} or ${other}? Type it one of those two ways.`,
    whole: "Type a number without decimals.",
    decimals: (most) => `Use up to ${most} decimals.`,
    min: (min) => `It can't be less than ${min}.`,
    max: (max) => `It can't be more than ${max}.`,
    unreadable: (example) => `Type just the number, like ${example}.`,
  },
  es: {
    unclear: (one, other) =>
      `¿Es ${one} o ${other}? Escribilo de una de esas dos formas.`,
    whole: "Escribí un número sin decimales.",
    decimals: (most) => `Usá hasta ${most} decimales.`,
    min: (min) => `No puede ser menos de ${min}.`,
    max: (max) => `No puede ser más de ${max}.`,
    unreadable: (example) => `Escribí solo el número, como ${example}.`,
  },
  pt: {
    unclear: (one, other) =>
      `É ${one} ou ${other}? Escreva de uma dessas duas formas.`,
    whole: "Escreva um número sem decimais.",
    decimals: (most) => `Use até ${most} casas decimais.`,
    min: (min) => `Não pode ser menos de ${min}.`,
    max: (max) => `Não pode ser mais de ${max}.`,
    unreadable: (example) => `Escreva só o número, como ${example}.`,
  },
}

/** What a field says of a text it can't read, or nothing when it can. */
export const numberProblem = (
  typed: string,
  locale: string,
  options: NumberFieldOptions = {}
): string | undefined => {
  const reading = readNumber(typed, options)
  if (reading.kind !== "refused") {
    return undefined
  }
  const words = WORDS[locale.split("-")[0].toLowerCase()] ?? WORDS.en
  const { decimals = 2 } = options
  const write = (value: string | number) =>
    writeNumber(value, locale, {
      decimals,
      scale: Number.isInteger(Number(value)) ? 0 : 2,
    })

  switch (reading.why) {
    case "unclear":
      return words.unclear(...(reading.readings.map(write) as [string, string]))
    case "decimals":
      return reading.decimals === 0
        ? words.whole
        : words.decimals(reading.decimals)
    case "min":
      return words.min(write(reading.min))
    case "max":
      return words.max(write(reading.max))
    default:
      return words.unreadable(write(decimals === 0 ? 1250 : 1250.5))
  }
}
