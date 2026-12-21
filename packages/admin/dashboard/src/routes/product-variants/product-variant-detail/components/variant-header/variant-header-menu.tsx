import {
  ArrowUpRightOnBox,
  GlobeEurope,
  PencilSquare,
  Trash,
} from "@medusajs/icons"
import { usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { useDeleteVariant } from "../../../../../hooks/api/products"
import { getVariantTitle } from "../../../../../lib/default-names"
import { useStorefrontHref } from "../../../../../lib/storefront"
import { useFeatureFlag } from "../../../../../providers/feature-flag-provider"
import { ExtendedVariant } from "../../constants"

/** Pagly: the variant's "…" menu, drawn in the page header. */
export const VariantHeaderMenu = ({
  variant,
}: {
  variant: ExtendedVariant
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const navigate = useNavigate()
  const isTranslationsEnabled = useFeatureFlag("translation")
  const storefrontHref = useStorefrontHref()
  const viewHref = variant.product?.handle
    ? storefrontHref(
        `/products/${encodeURIComponent(variant.product.handle)}?v_id=${
          variant.id
        }`
      )
    : undefined

  const title = getVariantTitle(variant.title, variant.product?.title)

  const { mutateAsync } = useDeleteVariant(variant.product_id!, variant.id)

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("products.variant.deleteWarning", {
        title,
      }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (!res) {
      return
    }

    await mutateAsync(undefined, {
      onSuccess: () => {
        navigate("..", { replace: true })
      },
    })
  }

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
            // Pagly: open the product page with this variant selected.
            ...(viewHref
              ? [
                  {
                    label: t("onlineStore.view"),
                    href: viewHref,
                    icon: <ArrowUpRightOnBox />,
                    disabled: variant.product?.status !== "published",
                    disabledTooltip: t("onlineStore.unavailable.product"),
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
                    to: `/settings/translations/edit?reference=product_variant&reference_id=${variant.id}`,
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
              onClick: handleDelete,
              icon: <Trash />,
            },
          ],
        },
      ]}
    />
  )
}
