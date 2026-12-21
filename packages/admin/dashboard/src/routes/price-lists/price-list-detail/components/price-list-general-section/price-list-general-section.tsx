import { HttpTypes } from "@medusajs/types"
import { Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { usePriceListPrices } from "../../../../../hooks/api"

type PriceListGeneralSectionProps = {
  priceList: HttpTypes.AdminPriceList
}

/**
 * Pagly: the price list's rows. The title, the status and the "…" menu are
 * the page header's (price-list-detail.tsx).
 */
export const PriceListGeneralSection = ({
  priceList,
}: PriceListGeneralSectionProps) => {
  const { t } = useTranslation()
  const {
    count: overrideCount,
    isLoading,
    error,
  } = usePriceListPrices(priceList.id, {
    limit: 1,
  })

  const type =
    priceList.type === "sale"
      ? t("priceLists.fields.type.options.sale.label")
      : t("priceLists.fields.type.options.override.label")

  return (
    <Container className="divide-y p-0">
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text leading="compact" size="small" weight="plus">
          {t("fields.type")}
        </Text>
        <Text size="small" className="text-pretty">
          {type}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text leading="compact" size="small" weight="plus">
          {t("fields.description")}
        </Text>
        <Text size="small" className="text-pretty">
          {priceList.description}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text leading="compact" size="small" weight="plus">
          {t("priceLists.fields.priceOverrides.label")}
        </Text>
        {!isLoading && !error && (
          <Text size="small" className="text-pretty">
            {overrideCount || "-"}
          </Text>
        )}
      </div>
    </Container>
  )
}
