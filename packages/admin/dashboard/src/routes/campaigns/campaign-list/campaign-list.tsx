import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useTranslation } from "react-i18next"

import { LayoutComposer } from "../../../components/layout-composer"
import { PaglyListPage } from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { CampaignListTable } from "./components/campaign-list-table"
import { ConfigurableCampaignListTable } from "./components/configurable-campaign-list-table"

export const CampaignList = () => {
  const { t } = useTranslation()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  return (
    <PaglyListPage
      title={t("campaigns.domain")}
      primary={{
        label: t("emptyStates.campaigns.action"),
        to: "/campaigns/create",
      }}
    >
      <LayoutComposer
        widgetsZonePrefix="campaign.list"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        sections={{
          main: (
            <LayoutComposer.Entry id="CampaignListTable">
              {isViewConfigEnabled ? (
                <ConfigurableCampaignListTable />
              ) : (
                <CampaignListTable />
              )}
            </LayoutComposer.Entry>
          ),
        }}
      />
    </PaglyListPage>
  )
}
