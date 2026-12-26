import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useLocation } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { usePermissions } from "../../../providers/permissions-provider"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { CustomerListTable } from "./components/customer-list-table"
import { ConfigurableCustomerListTable } from "./components/customer-list-table/configurable-customer-list-table"

export const CustomersList = () => {
  const { t } = useTranslation()
  const { hasPermission } = usePermissions()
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
        </>
      }
      primary={
        hasPermission("customer:create") && {
          label: t("emptyStates.customers.action"),
          to: "/customers/create",
        }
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
