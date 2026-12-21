import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ShippingOptionTypeListTable } from "./components/shipping-option-type-list-table"
import { ConfigurableShippingOptionTypeListTable } from "./components/shipping-option-type-list-table/configurable-shipping-option-type-list-table"

export const ShippingOptionTypeList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      {/* Pagly: no Create; a store only reads the platform's types
          (Pagly-Core/pagly-app#252). */}
      <PageHeader
        title={t("shippingOptionTypes.domain")}
        subtitle={
          isViewConfigEnabled ? t("shippingOptionTypes.subtitle") : undefined
        }
      />
      <LayoutComposer
        widgetsZonePrefix="shipping_option_type.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="ShippingOptionTypeListTable">
              {isViewConfigEnabled ? (
                <ConfigurableShippingOptionTypeListTable />
              ) : (
                <ShippingOptionTypeListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
