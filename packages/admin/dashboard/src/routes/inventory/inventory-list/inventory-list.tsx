import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ConfigurableInventoryListTable } from "./components/configurable-inventory-list-table"
import {
  InventoryListTable,
  useInventoryListTabs,
} from "./components/inventory-list-table"
import { useInventoryStats } from "./components/inventory-stats"

export const InventoryItemListTable = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  // The same query the table reads its figures from: asked once. The
  // configurable table has no tabs, so it asks nothing.
  const stats = useInventoryStats({ enabled: !isViewConfigEnabled })
  const tabs = useInventoryListTabs(stats)

  return (
    <PaglyListPage
      title={t("inventory.domain")}
      subtitle={isViewConfigEnabled ? t("inventory.subtitle") : undefined}
      actions={
        <>
          <Button size="small" variant="secondary" asChild>
            <Link to={`export${location.search}`}>{t("actions.export")}</Link>
          </Button>
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("inventory.list.create")}</Link>
          </Button>
        </>
      }
      tabs={tabs ? { items: tabs, param: "stock" } : undefined}
    >
      <LayoutComposer
        widgetsZonePrefix="inventory_item.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="InventoryListTable">
                {isViewConfigEnabled ? (
                  <ConfigurableInventoryListTable />
                ) : (
                  <InventoryListTable />
                )}
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </PaglyListPage>
  )
}
