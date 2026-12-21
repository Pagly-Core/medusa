import {
  ArrowUpRightOnBox,
  GlobeEurope,
  PencilSquare,
  Trash,
} from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { useStorefrontHref } from "../../../../../lib/storefront"
import { useFeatureFlag } from "../../../../../providers/feature-flag-provider"
import { useDeleteProductCategoryAction } from "../../../common/hooks/use-delete-product-category-action"

/** Pagly: the category's "…" menu, drawn in the page header. */
export const CategoryHeaderMenu = ({
  category,
}: {
  category: HttpTypes.AdminProductCategory
}) => {
  const { t } = useTranslation()
  const isTranslationsEnabled = useFeatureFlag("translation")
  const viewHref = useStorefrontHref()(
    `/categories/${encodeURIComponent(category.handle)}`
  )

  const handleDelete = useDeleteProductCategoryAction(category)

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              label: t("actions.edit"),
              icon: <PencilSquare />,
              to: "edit",
            },
            // Pagly: open the category's page in the online store,
            // which hides inactive and internal categories.
            ...(viewHref
              ? [
                  {
                    label: t("onlineStore.view"),
                    icon: <ArrowUpRightOnBox />,
                    href: viewHref,
                    disabled: !category.is_active || category.is_internal,
                    disabledTooltip: t("onlineStore.unavailable.category"),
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
                    to: `/settings/translations/edit?reference=product_category&reference_id=${category.id}`,
                    icon: <GlobeEurope />,
                  },
                ],
              },
            ]
          : []),
        {
          actions: [
            {
              label: t("actions.delete"),
              icon: <Trash />,
              onClick: handleDelete,
            },
          ],
        },
      ]}
    />
  )
}
