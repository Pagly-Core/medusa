import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ProductOptionListTable } from "./components/product-option-list-table"
import { ConfigurableProductOptionListTable } from "./components/product-option-list-table/configurable-product-option-list-table"

export const ProductOptionList = () => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  // The create form puts the list's filters back when it closes.
  const params = searchParams.toString()

  return (
    <PaglyListPage
      title={t("productOptions.domain")}
      subtitle={isViewConfigEnabled ? t("productOptions.subtitle") : undefined}
      actions={
        <Button size="small" variant="primary" asChild>
          <Link
            to="create"
            state={params ? { restore_params: params } : undefined}
          >
            {t("actions.create")}
          </Link>
        </Button>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="product_option.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="ProductOptionListTable">
              {isViewConfigEnabled ? (
                <ConfigurableProductOptionListTable />
              ) : (
                <ProductOptionListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
