import i18n from "i18next"

import { currencies } from "./data/currencies"

// Pagly: amounts read in the admin's language, not the browser's (F29-75).
// Plain "es" writes "24.900,00 $" and leaves 1234 ungrouped, so Spanish
// reads as in Uruguay: "$ 24.900,00". The resolved language first, so a tag
// Intl can't read ("es_UY") never reaches it.
export const getAmountLocale = () => {
  const language = i18n.resolvedLanguage ?? i18n.language
  return language === "es" ? "es-UY" : language || undefined
}

export const getDecimalDigits = (currency: string) => {
  return currencies[currency.toUpperCase()]?.decimal_digits ?? 0
}

/**
 * Returns a formatted amount based on the currency code using the browser's locale
 * @param amount - The amount to format
 * @param currencyCode - The currency code to format the amount in
 * @returns - The formatted amount
 *
 * @example
 * getFormattedAmount(10, "usd") // '$10.00' if the browser's locale is en-US
 * getFormattedAmount(10, "usd") // '10,00 $' if the browser's locale is fr-FR
 */
export const getLocaleAmount = (
  amount: number,
  currencyCode: string,
  // Pagly: "$ 290" rather than "$ 290.00" where cents add nothing, and
  // "USD 10" where a bare "$" could be another currency.
  {
    wholeWithoutCents = false,
    currencyDisplay = "narrowSymbol",
  }: { wholeWithoutCents?: boolean; currencyDisplay?: "narrowSymbol" | "code" } = {}
) => {
  const formatter = new Intl.NumberFormat(getAmountLocale(), {
    style: "currency",
    currencyDisplay,
    currency: currencyCode,
    ...(wholeWithoutCents && Number.isInteger(amount)
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : {}),
  })

  return formatter.format(amount)
}

export const getNativeSymbol = (currencyCode: string) => {
  const formatted = new Intl.NumberFormat(getAmountLocale(), {
    style: "currency",
    currency: currencyCode,
    currencyDisplay: "narrowSymbol",
  }).format(0)

  return formatted.replace(/\d/g, "").replace(/[.,]/g, "").trim()
}

/** Pagly: a bare amount, "0,00", as the money fields write it: for their placeholders. */
export const getPlainAmount = (amount: number, currencyCode: string) => {
  const digits = getDecimalDigits(currencyCode)

  return new Intl.NumberFormat(getAmountLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount)
}

/** Pagly: what lowers a total, or went back, carries a minus before its symbol, as a discount does. */
export const getSignedAmount = (amount: number, currencyCode: string) =>
  `${amount < 0 ? "−" : ""}${getLocaleAmount(Math.abs(amount), currencyCode)}`

/**
 * In some cases we want to display the amount with the currency code and symbol,
 * in the format of "symbol amount currencyCode". This breaks from the
 * user's locale and is only used in cases where we want to display the
 * currency code and symbol explicitly, e.g. for totals.
 */
export const getStylizedAmount = (amount: number, currencyCode: string) => {
  const symbol = getNativeSymbol(currencyCode)
  const decimalDigits = getDecimalDigits(currencyCode)

  const lessThanRoundingPrecission = isAmountLessThenRoundingError(
    amount,
    currencyCode
  )

  const total = amount.toLocaleString(getAmountLocale(), {
    minimumFractionDigits: decimalDigits,
    maximumFractionDigits: decimalDigits,
    signDisplay: lessThanRoundingPrecission ? "exceptZero" : "auto",
  })

  return `${symbol} ${total} ${currencyCode.toUpperCase()}`
}

/**
 * Returns true if the amount is less than the rounding error for the currency
 * @param amount - The amount to check
 * @param currencyCode - The currency code to check the amount in
 * @returns - True if the amount is less than the rounding error, false otherwise
 *
 * For example returns true if amount is < 0.005 for a USD | EUR etc.
 */
export const isAmountLessThenRoundingError = (
  amount: number,
  currencyCode: string
) => {
  const decimalDigits = getDecimalDigits(currencyCode)
  return Math.abs(amount) < 1 / 10 ** decimalDigits / 2
}
