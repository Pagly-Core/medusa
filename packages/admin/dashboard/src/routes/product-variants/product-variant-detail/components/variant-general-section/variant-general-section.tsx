import { Badge, Container } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { SectionRow } from "../../../../../components/common/section"
import { isDefaultOptionValue } from "../../../../../lib/default-names"
import { ExtendedVariant } from "../../constants"

type VariantGeneralSectionProps = {
  variant: ExtendedVariant
}

/** Pagly: the variant's name and menu are in the page header (VariantHeader). */
export function VariantGeneralSection({ variant }: VariantGeneralSectionProps) {
  const { t } = useTranslation()

  return (
    <Container className="divide-y p-0">
      <SectionRow title={t("fields.sku")} value={variant.sku} />
      <SectionRow title={t("fields.barcode")} value={variant.barcode || null} />
      <SectionRow title={t("fields.ean")} value={variant.ean || null} />
      <SectionRow title={t("fields.upc")} value={variant.upc || null} />
      {/* Pagly: no row for the default option of a one-version product. */}
      {variant.options
        ?.filter((o) => !isDefaultOptionValue(o.value))
        .map((o) => (
          <SectionRow
            key={o.id}
            title={o.option?.title!}
            value={<Badge size="2xsmall">{o.value}</Badge>}
          />
        ))}
    </Container>
  )
}
