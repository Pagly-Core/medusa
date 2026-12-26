import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { SalesChannelListTable } from "./components/sales-channel-list-table"
import { ConfigurableSalesChannelListTable } from "./components/configurable-sales-channel-list-table"

export const SalesChannelList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={t("salesChannels.domain")}
        subtitle={isViewConfigEnabled ? t("salesChannels.subtitle") : undefined}
        primary={{
          label: t("emptyStates.salesChannels.action"),
          to: "/settings/sales-channels/create",
        }}
      />
      <LayoutComposer
        widgetsZonePrefix="sales_channel.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="SalesChannelListTable">
              {isViewConfigEnabled ? (
                <ConfigurableSalesChannelListTable />
              ) : (
                <SalesChannelListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </div>
  )
}
