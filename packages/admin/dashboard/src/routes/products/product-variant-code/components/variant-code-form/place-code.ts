import { CodeField } from "./taken-code"

/** Whether a number's last digit is the one its other digits give. */
const hasCheckDigit = (code: string) => {
  const digits = [...code].map(Number)
  const check = digits.pop()!
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 ? 1 : 3), 0)
  return (10 - (sum % 10)) % 10 === check
}

const FORMATS: Partial<Record<CodeField, RegExp>> = {
  ean: /^(\d{8}|\d{13})$/,
  upc: /^\d{12}$/,
}

const isValidIn = (field: CodeField, code: string) => {
  const format = FORMATS[field]
  return !format || (format.test(code) && hasCheckDigit(code))
}

/**
 * Where a new code goes, in place of one saved in `savedIn`: every field that
 * had the old one, but the EAN and the UPC only take a valid one, as shopping
 * feeds read them. With no other place for it, it is the barcode, if free.
 */
export const placeCode = (
  code: string,
  savedIn: CodeField[],
  isBarcodeFree: boolean
): CodeField[] => {
  const valid = savedIn.filter((field) => isValidIn(field, code))

  if (!code || (!valid.length && !isBarcodeFree)) {
    return savedIn
  }
  return valid.length ? valid : ["barcode"]
}
