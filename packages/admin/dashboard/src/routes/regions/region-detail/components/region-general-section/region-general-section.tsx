import { Badge, Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { HttpTypes } from "@medusajs/types"
import { ListSummary } from "../../../../../components/common/list-summary/index.ts"
import { currencyName } from "../../../../../lib/currency-name.ts"
import { currencies } from "../../../../../lib/data/currencies.ts"
import { formatProvider } from "../../../../../lib/format-provider.ts"
import { useShownPaymentProviders } from "../../../common/hooks/use-shown-payment-providers.ts"
import { SectionRow } from "../../../../../components/common/section/section-row.tsx"
import { regionPricePreference } from "../../../../../lib/price-preferences.ts"

type RegionGeneralSectionProps = {
  region: HttpTypes.AdminRegion
  pricePreferences: HttpTypes.AdminPricePreference[]
}

export const RegionGeneralSection = ({
  region,
  pricePreferences,
}: RegionGeneralSectionProps) => {
  const { t, i18n } = useTranslation()
  // Pagly: the region's own row, else its currency's (Pagly-Core/pagly-app#325).
  const pricePreferenceForRegion = regionPricePreference(
    pricePreferences,
    region
  )

  const paymentProviders = useShownPaymentProviders(region.payment_providers)

  return (
    <Container className="divide-y p-0">
      <SectionRow
        title={t("fields.currency")}
        value={
          <div className="flex items-center gap-x-2">
            <Badge size="2xsmall" className="uppercase">
              {region.currency_code}
            </Badge>
            <Text size="small" leading="compact">
              {/* Pagly: in the admin's language (Pagly-Core/pagly-app#267). */}
              {currencyName(
                region.currency_code,
                currencies[region.currency_code.toUpperCase()]?.name,
                i18n.language
              )}
            </Text>
          </div>
        }
      />

      <SectionRow
        title={t("fields.automaticTaxes")}
        value={region.automatic_taxes ? t("filters.radio.yes") : t("filters.radio.no")}
      />

      <SectionRow
        title={t("fields.taxInclusivePricing")}
        value={
          pricePreferenceForRegion?.is_tax_inclusive
            ? t("filters.radio.yes")
            : t("filters.radio.no")
        }
      />

      <SectionRow
        title={t("fields.paymentProviders")}
        value={
          <div className="inline-flex">
            {paymentProviders.length ? (
              <ListSummary
                list={paymentProviders.map((p) => formatProvider(p.id))}
              />
            ) : (
              "-"
            )}
          </div>
        }
      />
    </Container>
  )
}
