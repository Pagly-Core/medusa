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
        actions={
          <Button size="small" variant="primary" asChild>
            <Link to="/settings/sales-channels/create">
              {t("actions.create")}
            </Link>
          </Button>
        }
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
