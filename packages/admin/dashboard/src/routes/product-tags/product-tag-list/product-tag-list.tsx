import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useSectionTabs } from "../../../components/layout/section-tabs"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ProductTagListTable } from "./components/product-tag-list-table"
import { ConfigurableProductTagListTable } from "./components/product-tag-list-table/configurable-product-tag-list-table"

export const ProductTagList = () => {
  const { t } = useTranslation()
  const tabs = useSectionTabs()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("productTags.domain")}
      primary={{
        label: t("emptyStates.productTags.action"),
        to: "create",
      }}
      tabs={tabs}
    >
      <LayoutComposer
        widgetsZonePrefix="product_tag.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="ProductTagListTable">
              {isViewConfigEnabled ? (
                <ConfigurableProductTagListTable />
              ) : (
                <ProductTagListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
