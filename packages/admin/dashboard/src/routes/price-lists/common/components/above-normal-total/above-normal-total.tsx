import { HttpTypes } from "@medusajs/types"
import { useMemo } from "react"
import { Control, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { countAboveNormal, NormalPrices } from "../../above-normal"

type AboveNormalTotalProps = {
  control: Control<any>
  normalPrices: NormalPrices
  isSale: boolean
  regions: HttpTypes.AdminRegion[]
  pricePreferences: HttpTypes.AdminPricePreference[]
}

/**
 * Pagly: how many of the grid's prices are higher than the normal one, under
 * the grid. It alone follows every price, so the grid isn't drawn again.
 */
export const AboveNormalTotal = ({
  control,
  normalPrices,
  isSale,
  regions,
  pricePreferences,
}: AboveNormalTotalProps) => {
  const { t } = useTranslation()
  const products = useWatch({ control, name: "products" })

  const total = useMemo(
    () => countAboveNormal(products, normalPrices, regions, pricePreferences),
    [products, normalPrices, regions, pricePreferences]
  )

  return (
    <div role="status" className="shrink-0">
      {total > 0 && (
        <p className="txt-compact-small text-ui-tag-orange-text bg-ui-bg-base border-t px-4 py-2">
          {isSale
            ? t("priceLists.aboveNormal.sale.total", { total })
            : t("priceLists.aboveNormal.override.total", { total })}
        </p>
      )}
    </div>
  )
}
