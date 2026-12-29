import { HttpTypes } from "@medusajs/types"
import { useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"

import { getLocaleAmount } from "../../../../lib/money-amount-helpers"
import { normalBelow, normalPricesOf, PriceTarget } from "../above-normal"
import { PriceListType } from "../constants"

/**
 * Pagly: what the merchant is told of a list's price that is higher than the
 * normal one. A sale charges the lower of the two, so there it only says that
 * the price doesn't lower it.
 */
export const useAboveNormal = ({
  type,
  products,
  pricePreferences,
}: {
  type: string | undefined
  products: HttpTypes.AdminProduct[] | undefined
  pricePreferences: HttpTypes.AdminPricePreference[]
}) => {
  const { t } = useTranslation()
  const normalPrices = useMemo(() => normalPricesOf(products), [products])
  const isSale = type === PriceListType.SALE

  const noteOf = useCallback(
    (amount: unknown, target: PriceTarget) => {
      const normal = normalBelow(amount, target, normalPrices, pricePreferences)

      if (normal === undefined) {
        return undefined
      }

      const price = getLocaleAmount(normal, target.currencyCode, {
        wholeWithoutCents: true,
      })

      return isSale
        ? t("priceLists.aboveNormal.sale.price", { price })
        : t("priceLists.aboveNormal.override.price", { price })
    },
    [t, isSale, normalPrices, pricePreferences]
  )

  /** Of a cell: its own price, else one of those it has by quantity. */
  const cellNoteOf = useCallback(
    (amount: unknown, tiers: unknown, target: PriceTarget) => {
      const isAbove = (tier: { amount?: unknown; min_quantity?: any }) =>
        noteOf(tier?.amount, { ...target, quantity: tier?.min_quantity })

      return (
        noteOf(amount, target) ??
        (Array.isArray(tiers) && tiers.some(isAbove)
          ? isSale
            ? t("priceLists.aboveNormal.sale.conditional")
            : t("priceLists.aboveNormal.override.conditional")
          : undefined)
      )
    },
    [t, isSale, noteOf]
  )

  return { normalPrices, isSale, noteOf, cellNoteOf }
}
