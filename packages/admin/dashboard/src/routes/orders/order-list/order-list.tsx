import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { OrderListTable, useOrderListTabs } from "./components/order-list-table"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ConfigurableOrderListTable } from "./components/order-list-table/configurable-order-list-table"
import { useOrderStats } from "./components/order-list-table/order-stats"

export const OrderList = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  // The same query the table reads its figures from: asked once. The
  // configurable table has no tabs, so it asks nothing.
  const stats = useOrderStats({ enabled: !isViewConfigEnabled })
  const tabs = useOrderListTabs(stats)

  return (
    <PaglyListPage
      title={t("orders.domain")}
      actions={
        <Button size="small" variant="secondary" asChild>
          <Link to={`export${location.search}`}>{t("actions.export")}</Link>
        </Button>
      }
      // Pagly: the draft orders' screen makes an order too. See PAGLY-CORE-DIVERGENCE.md.
      primary={{ label: t("orders.createOrder"), to: "/draft-orders/create" }}
      tabs={tabs ? { items: tabs, param: "tab" } : undefined}
    >
      <LayoutComposer
        widgetsZonePrefix="order.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        hasOutlet={false}
        sections={{
          main: (
            <LayoutComposer.Entry id="OrderListTable">
              {isViewConfigEnabled ? (
                <ConfigurableOrderListTable />
              ) : (
                <OrderListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
