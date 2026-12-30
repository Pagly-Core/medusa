import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useVariants } from "../../../hooks/api/product-variants"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import {
  ProductListTable,
  useProductListTabs,
  useStatusCounts,
} from "./components/product-list-table"
import { ConfigurableProductListTable } from "./components/product-list-table/configurable-product-list-table"

export const ProductList = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  const counts = useStatusCounts()
  const tabs = useProductListTabs(counts)
  const { count: variantCount } = useVariants({ limit: 1, fields: "id" })

  const facts = [
    counts.all !== undefined &&
      t("products.list.productCount", { count: counts.all }),
    variantCount !== undefined &&
      t("products.variantCount", { count: variantCount }),
  ].filter(Boolean) as string[]

  return (
    <PaglyListPage
      title={t("products.domain")}
      facts={facts}
      actions={
        <>
          <Button size="small" variant="secondary" asChild>
            <Link to={`export${location.search}`}>{t("actions.export")}</Link>
          </Button>
          <Button size="small" variant="secondary" asChild>
            <Link to={`import${location.search}`}>{t("actions.import")}</Link>
          </Button>
        </>
      }
      primary={{
        label: t("emptyStates.products.action"),
        options: [
          { label: t("products.pack.create.product"), to: "create" },
          { label: t("products.pack.create.pack"), to: "create?pack" },
        ],
      }}
      // The configurable table keeps status among its filters.
      tabs={isViewConfigEnabled ? undefined : { items: tabs, param: "status" }}
    >
      <LayoutComposer
        widgetsZonePrefix="product.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        // Pagly: both tables render the Outlet, so the composer's would mount route modals twice
        hasOutlet={false}
        sections={{
          main: (
            <LayoutComposer.Entry id="ProductListTable">
              {isViewConfigEnabled ? (
                <ConfigurableProductListTable />
              ) : (
                <ProductListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
