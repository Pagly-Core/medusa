import { PencilSquare } from "@medusajs/icons"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../components/common/action-menu"

/** Pagly: the inventory item's "…" menu, drawn in the page header. */
export const InventoryItemHeaderMenu = () => {
  const { t } = useTranslation()

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <PencilSquare />,
              label: t("actions.edit"),
              to: "edit",
            },
          ],
        },
      ]}
    />
  )
}
