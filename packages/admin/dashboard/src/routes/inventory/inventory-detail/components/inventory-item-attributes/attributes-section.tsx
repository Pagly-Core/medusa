import { Container } from "@medusajs/ui"

import { InventoryTypes } from "@medusajs/types"
import { useTranslation } from "react-i18next"
import { getFormattedCountry } from "../../../../../lib/addresses"
import {
  CardHeading,
  CardRow,
} from "../../../../products/product-detail/components/card-parts"

type InventoryItemAttributeSectionProps = {
  inventoryItem: InventoryTypes.InventoryItemDTO
}

/**
 * Pagly: Atributos with their units (sides in centimetres, the weight, kept
 * in grams, in kilos), values on the right and a dash for what's empty.
 */
export const InventoryItemAttributeSection = ({
  inventoryItem,
}: InventoryItemAttributeSectionProps) => {
  const { t, i18n } = useTranslation()
  const unit = (value: number | null | undefined, unit: string, divide = 1) =>
    value === null || value === undefined || value === ("" as unknown)
      ? "—"
      : new Intl.NumberFormat(i18n.language, {
          style: "unit",
          unit,
          maximumFractionDigits: 3,
        }).format(Number(value) / divide)
  const text = (value: string | null | undefined) => value || "—"

  return (
    <Container className="divide-y p-0">
      <CardHeading
        title={t("products.attributes")}
        editTo="attributes"
        editLabel={t("actions.edit")}
      />
      <CardRow label={t("fields.height")}>
        {unit(inventoryItem.height, "centimeter")}
      </CardRow>
      <CardRow label={t("fields.width")}>
        {unit(inventoryItem.width, "centimeter")}
      </CardRow>
      <CardRow label={t("fields.length")}>
        {unit(inventoryItem.length, "centimeter")}
      </CardRow>
      <CardRow label={t("fields.weight")}>
        {unit(inventoryItem.weight, "kilogram", 1000)}
      </CardRow>
      <CardRow label={t("fields.unitOfMeasure")}>
        {text(inventoryItem.unit_of_measure)}
      </CardRow>
      <CardRow label={t("fields.midCode")}>
        {inventoryItem.mid_code ||
          (inventoryItem.hs_code
            ? t("products.page.shipping.notApplicable")
            : "—")}
      </CardRow>
      <CardRow label={t("fields.hsCode")}>{text(inventoryItem.hs_code)}</CardRow>
      <CardRow label={t("fields.material")}>
        {text(inventoryItem.material)}
      </CardRow>
      <CardRow label={t("fields.countryOfOrigin")}>
        {inventoryItem.origin_country
          ? getFormattedCountry(inventoryItem.origin_country)
          : "—"}
      </CardRow>
    </Container>
  )
}
