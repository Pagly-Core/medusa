/** Whether a number's last digit is the one its other digits give. */
export const hasCheckDigit = (code: string) => {
  const digits = [...code].map(Number)
  const check = digits.pop()!
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 ? 1 : 3), 0)
  return (10 - (sum % 10)) % 10 === check
}

/** Whether it is an EAN, a UPC or a GTIN, with its check digit. */
export const isBarcode = (code: string) =>
  /^(\d{8}|\d{12,14})$/.test(code) && hasCheckDigit(code)
