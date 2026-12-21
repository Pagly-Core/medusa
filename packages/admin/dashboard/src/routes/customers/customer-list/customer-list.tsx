import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { PermissionGuard } from "../../../components/common/permission-guard"
import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { CustomerListTable } from "./components/customer-list-table"
import { ConfigurableCustomerListTable } from "./components/customer-list-table/configurable-customer-list-table"

export const CustomersList = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("customers.domain")}
      actions={
        <>
          <Button size="small" variant="secondary" asChild>
            <Link to={`export${location.search}`}>{t("actions.export")}</Link>
          </Button>
          <PermissionGuard resource="customer" operation="create">
            <Button size="small" variant="primary" asChild>
              <Link to="/customers/create">{t("actions.create")}</Link>
            </Button>
          </PermissionGuard>
        </>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="customer.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="CustomerListTable">
              {isViewConfigEnabled ? (
                <ConfigurableCustomerListTable />
              ) : (
                <CustomerListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
