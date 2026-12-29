import { PencilSquare, Trash } from "@medusajs/icons"

import { ActionMenu } from "../../../../components/common/action-menu"
import { AdminInventoryItem } from "@medusajs/types"
import { useDeleteInventoryItem } from "../../../../hooks/api/inventory"
import { hasNoProduct } from "./has-no-product"
import { usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

export const InventoryActions = ({
  item,
  onDeleted,
}: {
  item: AdminInventoryItem
  onDeleted?: () => void
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync } = useDeleteInventoryItem(item.id)

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("inventory.deleteWarning"),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (!res) {
      return
    }

    await mutateAsync()
    onDeleted?.()
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <PencilSquare />,
              label: t("actions.edit"),
              to: `${item.id}/edit`,
            },
          ],
        },
        // Pagly: a product would be left without the stock it sells.
        ...(hasNoProduct(item)
          ? [
              {
                actions: [
                  {
                    icon: <Trash />,
                    label: t("actions.delete"),
                    onClick: handleDelete,
                  },
                ],
              },
            ]
          : []),
      ]}
    />
  )
}
