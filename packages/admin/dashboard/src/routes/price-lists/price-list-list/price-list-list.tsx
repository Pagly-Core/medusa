import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { PriceListListTable } from "./components/price-list-list-table"
import { ConfigurablePriceListListTable } from "./components/price-list-list-table/configurable-price-list-list-table"

export const PriceListList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("priceLists.domain")}
      subtitle={isViewConfigEnabled ? t("priceLists.subtitle") : undefined}
      actions={
        <Button size="small" variant="primary" asChild>
          <Link to="create">{t("actions.create")}</Link>
        </Button>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="price_list.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="PriceListListTable">
              {isViewConfigEnabled ? (
                <ConfigurablePriceListListTable />
              ) : (
                <PriceListListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
