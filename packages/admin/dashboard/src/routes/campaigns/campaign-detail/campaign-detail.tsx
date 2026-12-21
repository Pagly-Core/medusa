import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useLoaderData, useParams } from "react-router-dom"

import { useCampaign } from "../../../hooks/api/campaigns"
import { CampaignBudget } from "./components/campaign-budget"
import { CampaignGeneralSection } from "./components/campaign-general-section"
import { CampaignPromotionSection } from "./components/campaign-promotion-section"
import { ConfigurableCampaignPromotionSection } from "./components/campaign-promotion-section/configurable-campaign-promotion-section"
import { CampaignSpend } from "./components/campaign-spend"
import { campaignLoader } from "./loader"

import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { CampaignConfigurationSection } from "./components/campaign-configuration-section"
import { CAMPAIGN_DETAIL_FIELDS } from "./constants"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { StatusBadge } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { campaignStatus, statusColor } from "../common/utils/campaign-status"
import { CampaignHeaderMenu } from "./components/campaign-general-section/campaign-header-menu"

export const CampaignDetail = () => {
  const { t } = useTranslation()
  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof campaignLoader>
  >

  const { id } = useParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  const { campaign, isLoading, isError, error } = useCampaign(
    id!,
    { fields: CAMPAIGN_DETAIL_FIELDS },
    { initialData }
  )

  if (isLoading || !campaign) {
    return (
      <TwoColumnPageSkeleton
        mainSections={2}
        sidebarSections={3}
        showJSON
        showMetadata
      />
    )
  }

  if (isError) {
    throw error
  }

  const status = campaignStatus(campaign)

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={campaign.name}
        badges={
          <StatusBadge color={statusColor(status)}>
            {t(`campaigns.status.${status}`)}
          </StatusBadge>
        }
        menu={<CampaignHeaderMenu campaign={campaign} />}
      />
      <LayoutComposer
        widgetsZonePrefix="campaign.details"
        preferredLayoutId={CORE_LAYOUT_IDS.TWO_COLUMN}
        data={campaign}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="CampaignGeneralSection">
                <CampaignGeneralSection campaign={campaign} />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="CampaignPromotionSection">
                {isViewConfigEnabled ? (
                  <ConfigurableCampaignPromotionSection campaign={campaign} />
                ) : (
                  <CampaignPromotionSection campaign={campaign} />
                )}
              </LayoutComposer.Entry>
              {detailPageDefaultEntries(campaign)}
            </>
          ),
          side: (
            <>
              <LayoutComposer.Entry id="CampaignConfigurationSection">
                <CampaignConfigurationSection campaign={campaign} />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="CampaignSpend">
                <CampaignSpend campaign={campaign} />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="CampaignBudget">
                <CampaignBudget campaign={campaign} />
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </div>
  )
}
