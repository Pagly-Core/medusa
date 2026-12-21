import { HttpTypes } from "@medusajs/types"
import { Container } from "@medusajs/ui"

import { TaxRateLine } from "../../../common/components/tax-rate-line"

type TaxRegionProvinceDetailSectionProps = {
  taxRegion: HttpTypes.AdminTaxRegion
}

export const TaxRegionProvinceDetailSection = ({
  taxRegion,
}: TaxRegionProvinceDetailSectionProps) => {
  const defaultRates = taxRegion.tax_rates.filter((r) => r.is_default === true)

  // Pagly: the region's flag, name, warnings and menu are the page header's
  // (useTaxRegionHeader). The card keeps the default rates, and is not drawn
  // without any: the header's "no default rate" badge says so.
  if (!defaultRates.length) {
    return null
  }

  return (
    <Container className="divide-y p-0">
      {defaultRates.map((rate) => {
        return <TaxRateLine key={rate.id} taxRate={rate} isSublevelTaxRate />
      })}
    </Container>
  )
}
