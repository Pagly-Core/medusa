import { Component } from "@medusajs/icons"
import { useTranslation } from "react-i18next"

import { PageHeader } from "../../../../../components/layout/pagly-page"
import { getVariantTitle } from "../../../../../lib/default-names"
import { ExtendedVariant } from "../../constants"
import { VariantHeaderMenu } from "./variant-header-menu"

/**
 * Pagly: the variant page's header: its name (a product's one version is
 * headed with the product's title), a mark when it is an inventory kit,
 * what it is, and its menu.
 */
export const VariantHeader = ({ variant }: { variant: ExtendedVariant }) => {
  const { t } = useTranslation()
  const hasInventoryKit = (variant.inventory?.length ?? 0) > 1

  return (
    <PageHeader
      title={getVariantTitle(variant.title, variant.product?.title)}
      badges={
        hasInventoryKit ? (
          <span className="text-ui-fg-muted font-normal">
            <Component />
          </span>
        ) : undefined
      }
      facts={[t("labels.productVariant")]}
      menu={<VariantHeaderMenu variant={variant} />}
    />
  )
}
