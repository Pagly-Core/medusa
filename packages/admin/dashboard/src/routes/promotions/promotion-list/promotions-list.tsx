import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { PromotionListTable } from "./components/promotion-list-table"
import { ConfigurablePromotionListTable } from "./components/promotion-list-table/configurable-promotion-list-table"

export const PromotionsList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("promotions.domain")}
      actions={
        <Button size="small" variant="primary" asChild>
          <Link to="create">{t("actions.create")}</Link>
        </Button>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="promotion.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        // Pagly: both tables render the Outlet, so the composer's would mount route modals twice
        hasOutlet={false}
        sections={{
          main: (
            <LayoutComposer.Entry id="PromotionListTable">
              {isViewConfigEnabled ? (
                <ConfigurablePromotionListTable />
              ) : (
                <PromotionListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
