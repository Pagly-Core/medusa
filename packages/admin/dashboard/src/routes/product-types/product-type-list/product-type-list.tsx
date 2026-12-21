import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ProductTypeListTable } from "./components/product-type-list-table"
import { ConfigurableProductTypeListTable } from "./components/product-type-list-table/configurable-product-type-list-table"

export const ProductTypeList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("productTypes.domain")}
      subtitle={isViewConfigEnabled ? t("productTypes.subtitle") : undefined}
      actions={
        <Button size="small" variant="primary" asChild>
          <Link to="create">{t("actions.create")}</Link>
        </Button>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="product_type.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="ProductTypeListTable">
              {isViewConfigEnabled ? (
                <ConfigurableProductTypeListTable />
              ) : (
                <ProductTypeListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
