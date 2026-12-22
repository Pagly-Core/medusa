import { hasCheckDigit } from "../../../../../lib/scan"
import { CodeField } from "./taken-code"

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
