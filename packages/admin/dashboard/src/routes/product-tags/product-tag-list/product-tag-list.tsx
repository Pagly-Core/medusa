import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ProductTagListTable } from "./components/product-tag-list-table"
import { ConfigurableProductTagListTable } from "./components/product-tag-list-table/configurable-product-tag-list-table"

export const ProductTagList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("productTags.domain")}
      actions={
        <Button size="small" variant="primary" asChild>
          <Link to="create">{t("actions.create")}</Link>
        </Button>
      }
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
