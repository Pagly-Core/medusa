import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useSectionTabs } from "../../../components/layout/section-tabs"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ProductOptionListTable } from "./components/product-option-list-table"
import { ConfigurableProductOptionListTable } from "./components/product-option-list-table/configurable-product-option-list-table"

export const ProductOptionList = () => {
  const { t } = useTranslation()
  const tabs = useSectionTabs()
  const [searchParams] = useSearchParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  // The create form puts the list's filters back when it closes.
  const params = searchParams.toString()

  return (
    <PaglyListPage
      title={t("productOptions.domain")}
      subtitle={isViewConfigEnabled ? t("productOptions.subtitle") : undefined}
      primary={{
        label: t("emptyStates.productOptions.action"),
        to: "create",
        state: params ? { restore_params: params } : undefined,
      }}
      tabs={tabs}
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
