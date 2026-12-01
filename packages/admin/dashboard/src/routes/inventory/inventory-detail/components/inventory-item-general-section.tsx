import { HttpTypes } from "@medusajs/types"
import { useTranslation } from "react-i18next"

import { StatCards } from "../../../../components/layout/pagly-page"
import { formatQuantity } from "../../../../lib/format-quantity"

type InventoryItemGeneralSectionProps = {
  inventoryItem: HttpTypes.AdminInventoryItemResponse["inventory_item"]
}

/**
 * Pagly: the item's units as three cards, in stock, reserved and available,
 * each saying across how many locations. Its SKU is in the header.
 */
export const InventoryItemGeneralSection = ({
  inventoryItem,
}: InventoryItemGeneralSectionProps) => {
  const { t } = useTranslation()
  const places = inventoryItem.location_levels?.length ?? 0
  const where = t("inventory.item.places", { count: places })
  const units = (quantity: number) =>
    formatQuantity(quantity, inventoryItem.unit_of_measure)

  return (
    <StatCards
      cards={[
        {
          label: t("inventory.list.stats.units"),
          value: units(inventoryItem.stocked_quantity ?? 0),
          hint: where,
        },
        {
          label: t("inventory.list.stats.reserved"),
          value: units(inventoryItem.reserved_quantity ?? 0),
          hint: where,
        },
        {
          label: t("inventory.item.available"),
          value: units(
            (inventoryItem.stocked_quantity ?? 0) -
              (inventoryItem.reserved_quantity ?? 0)
          ),
          hint: where,
        },
      ]}
    />
  )
}
