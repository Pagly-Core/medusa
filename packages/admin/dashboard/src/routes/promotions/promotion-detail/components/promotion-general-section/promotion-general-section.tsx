import { HttpTypes } from "@medusajs/types"
import { Badge, Container, Copy, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { formatCurrency } from "../../../../../lib/format-currency"
import { formatPercentage } from "../../../../../lib/percentage-helpers"

type PromotionGeneralSectionProps = {
  promotion: HttpTypes.AdminPromotion
}

function getDisplayValue(promotion: HttpTypes.AdminPromotion) {
  const value = promotion.application_method?.value

  if (!value) {
    return null
  }

  if (promotion.application_method?.type === "fixed") {
    const currency = promotion.application_method?.currency_code

    if (!currency) {
      return null
    }

    return formatCurrency(value, currency)
  } else if (promotion.application_method?.type === "percentage") {
    return formatPercentage(value)
  }

  return null
}

/**
 * Pagly: the promotion's rows. Its code, status and "…" menu are the page
 * header's (promotion-detail.tsx).
 */
export const PromotionGeneralSection = ({
  promotion,
}: PromotionGeneralSectionProps) => {
  const { t } = useTranslation()
  const displayValue = getDisplayValue(promotion)

  return (
    <Container className="divide-y p-0">
      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        {/* Pagly: this row is how the promotion applies; the campaign has its
            own section (Pagly-Core/pagly-app#356). */}
        <Text size="small" weight="plus" leading="compact">
          {t("promotions.fields.method")}
        </Text>

        <Text size="small" leading="compact" className="text-pretty">
          {promotion.is_automatic
            ? t("promotions.form.method.automatic.title")
            : t("promotions.form.method.code.title")}
        </Text>
      </div>

      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" weight="plus" leading="compact">
          {t("fields.code")}
        </Text>

        <Copy
          content={promotion.code!}
          className="text-ui-tag-neutral-text"
          asChild
        >
          <Badge
            size="2xsmall"
            rounded="full"
            className="cursor-pointer text-pretty"
          >
            {promotion.code}
          </Badge>
        </Copy>
      </div>

      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        <Text size="small" weight="plus" leading="compact">
          {t("promotions.fields.type")}
        </Text>

        <Text size="small" leading="compact" className="text-pretty capitalize">
          {promotion.type}
        </Text>
      </div>

      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        <Text size="small" weight="plus" leading="compact">
          {t("promotions.fields.value")}
        </Text>

        <div className="flex items-center gap-x-2">
          <Text className="inline" size="small" leading="compact">
            {displayValue || "-"}
          </Text>
          {promotion?.application_method?.type === "fixed" && (
            <Badge size="2xsmall" rounded="full">
              {promotion?.application_method?.currency_code?.toUpperCase()}
            </Badge>
          )}
        </div>
      </div>

      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        <Text size="small" weight="plus" leading="compact">
          {t("promotions.fields.allocation")}
        </Text>

        <Text size="small" leading="compact" className="text-pretty capitalize">
          {promotion.application_method?.allocation!}
        </Text>
      </div>

      {promotion.application_method?.type === "fixed" && (
        <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
          <Text size="small" weight="plus" leading="compact">
            {t("promotions.fields.taxInclusive")}
          </Text>

          <div className="flex items-center gap-x-2">
            <Text className="inline" size="small" leading="compact">
              {promotion.is_tax_inclusive
                ? t("fields.true")
                : t("fields.false")}
            </Text>
          </div>
        </div>
      )}

      {typeof promotion.limit === "number" && (
        <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
          <Text size="small" weight="plus" leading="compact">
            Usage Limit
          </Text>

          <div className="flex items-center gap-x-2">
            <Text className="inline" size="small" leading="compact">
              {promotion.used || 0} / {promotion.limit}
            </Text>
          </div>
        </div>
      )}
    </Container>
  )
}
