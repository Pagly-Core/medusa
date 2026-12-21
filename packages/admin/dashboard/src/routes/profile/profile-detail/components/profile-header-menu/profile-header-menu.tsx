import { PencilSquare } from "@medusajs/icons"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../../components/common/action-menu"

/** Pagly: the profile's "…" menu, drawn in the page header. */
export const ProfileHeaderMenu = () => {
  const { t } = useTranslation()

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              label: t("actions.edit"),
              to: "edit",
              icon: <PencilSquare />,
            },
          ],
        },
      ]}
    />
  )
}
