import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { CustomerGroupListTable } from "./components/customer-group-list-table"
import { ConfigurableCustomerGroupListTable } from "./components/customer-group-list-table/configurable-customer-group-list-table"

export const CustomerGroupsList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("customerGroups.domain")}
      actions={
        <Button size="small" variant="primary" asChild>
          <Link to="/customer-groups/create">{t("actions.create")}</Link>
        </Button>
      }
    >
      <LayoutComposer
        widgetsZonePrefix="customer_group.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="CustomerGroupListTable">
              {isViewConfigEnabled ? (
                <ConfigurableCustomerGroupListTable />
              ) : (
                <CustomerGroupListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
