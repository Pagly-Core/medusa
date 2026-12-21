import {
  ArrowUpRightOnBox,
  GlobeEurope,
  PencilSquare,
  Trash,
} from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { useDeleteCollection } from "../../../../../hooks/api/collections"
import { useStorefrontHref } from "../../../../../lib/storefront"
import { useFeatureFlag } from "../../../../../providers/feature-flag-provider"

/** Pagly: the collection's "…" menu, drawn in the page header. */
export const CollectionHeaderMenu = ({
  collection,
}: {
  collection: HttpTypes.AdminCollection
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const navigate = useNavigate()
  const isTranslationsEnabled = useFeatureFlag("translation")
  const viewHref = useStorefrontHref()(
    `/collections/${encodeURIComponent(collection.handle ?? "")}`
  )

  const { mutateAsync } = useDeleteCollection(collection.id!)

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("collections.deleteWarning", {
        count: 1,
        title: collection.title,
      }),
    })

    if (!res) {
      return
    }

    await mutateAsync()
    navigate("../", { replace: true })
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <PencilSquare />,
              label: t("actions.edit"),
              to: `/collections/${collection.id}/edit`,
              disabled: !collection.id,
            },
            // Pagly: open the collection's page in the online store.
            ...(viewHref
              ? [
                  {
                    icon: <ArrowUpRightOnBox />,
                    label: t("onlineStore.view"),
                    href: viewHref,
                    disabled: !collection.handle,
                  },
                ]
              : []),
          ],
        },
        ...(isTranslationsEnabled
          ? [
              {
                actions: [
                  {
                    label: t("translations.actions.manage"),
                    to: `/settings/translations/edit?reference=product_collection&reference_id=${collection.id}`,
                    icon: <GlobeEurope />,
                  },
                ],
              },
            ]
          : []),
        {
          actions: [
            {
              icon: <Trash />,
              label: t("actions.delete"),
              onClick: handleDelete,
              disabled: !collection.id,
            },
          ],
        },
      ]}
    />
  )
}
