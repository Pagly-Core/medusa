import { AdminCampaignResponse } from "@medusajs/types"
import { Badge, Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { currencyName } from "../../../../../lib/currency-name"
import { currencies } from "../../../../../lib/data/currencies"

type CampaignGeneralSectionProps = {
  campaign: AdminCampaignResponse["campaign"]
}

/**
 * Pagly: the campaign's rows. The name, the status and the "…" menu are the
 * page header's (campaign-detail.tsx).
 */
export const CampaignGeneralSection = ({
  campaign,
}: CampaignGeneralSectionProps) => {
  const { t, i18n } = useTranslation()

  return (
    <Container className="divide-y p-0">
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("campaigns.fields.identifier")}
        </Text>

        <Text size="small" leading="compact">
          {campaign.campaign_identifier}
        </Text>
      </div>

      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("fields.description")}
        </Text>

        <Text size="small" leading="compact">
          {campaign.description || "-"}
        </Text>
      </div>

      {campaign?.budget && campaign.budget.type === "spend" && (
        <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
          <Text size="small" leading="compact" weight="plus">
            {t("fields.currency")}
          </Text>

          <div>
            <Badge size="xsmall">{campaign?.budget.currency_code}</Badge>
            <Text className="inline pl-3" size="small" leading="compact">
              {/* Pagly: in the admin's language (Pagly-Core/pagly-app#267). */}
              {campaign.budget.currency_code &&
                currencyName(
                  campaign.budget.currency_code,
                  currencies[campaign.budget.currency_code.toUpperCase()]?.name,
                  i18n.language
                )}
            </Text>
          </div>
        </div>
      )}
    </Container>
  )
}
