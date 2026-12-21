import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { Button } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ShippingProfileListTable } from "./components/shipping-profile-list-table"
import { ConfigurableShippingProfileListTable } from "./components/shipping-profile-list-table/configurable-shipping-profile-list-table"

export const ShippingProfileList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("shippingProfile.domain")}
        subtitle={
          isViewConfigEnabled ? t("shippingProfile.subtitle") : undefined
        }
        actions={
          <Button size="small" variant="primary" asChild>
            <Link to="create">{t("actions.create")}</Link>
          </Button>
        }
      />
      <LayoutComposer
        widgetsZonePrefix="shipping_profile.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="ShippingProfileListTable">
              {isViewConfigEnabled ? (
                <ConfigurableShippingProfileListTable />
              ) : (
                <ShippingProfileListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
