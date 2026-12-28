/** Pagly: what a field for an amount needs to know of its currency. */

/** The decimals a currency has: 2 when it isn't a known one. */
export const currencyDecimals = (code: string) => {
  try {
    return (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency: code,
      }).resolvedOptions().maximumFractionDigits ?? 2
    )
  } catch {
    return 2
  }
}

/**
 * The ways a currency's amounts are written, to take them with an amount that
 * is pasted: "US$", "USD", "$". Another currency's sign isn't here on purpose:
 * 100 euros are not 100 pesos.
 */
export const currencySigns = (code: string, ...known: string[]) => {
  const signs = new Set([code, ...known])
  if (code.toLowerCase() === "usd") {
    signs.add("U$S")
  }
  for (const locale of ["en", "es", "es-UY", "pt-BR"]) {
    for (const currencyDisplay of ["symbol", "narrowSymbol"]) {
      try {
        const sign = new Intl.NumberFormat(locale, {
          style: "currency",
          currency: code,
          currencyDisplay: currencyDisplay as "symbol",
        })
          .formatToParts(1)
          .find(({ type }) => type === "currency")?.value
        sign && signs.add(sign)
      } catch {
        return [...signs]
      }
    }
  }
  return [...signs]
}
