import { HttpTypes } from "@medusajs/types"
import { Badge, Text, Tooltip, clx } from "@medusajs/ui"
import ReactCountryFlag from "react-country-flag"

import {
  ExclamationCircle,
  MapPin,
  Plus,
  Trash,
  PencilSquare,
} from "@medusajs/icons"
import { ComponentPropsWithoutRef, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import {
  Action,
  ActionMenu,
} from "../../../../../components/common/action-menu"
import { IconAvatar } from "../../../../../components/common/icon-avatar"
import { getCountryByIso2 } from "../../../../../lib/data/countries"
import {
  getProvinceByIso2,
  isProvinceInCountry,
} from "../../../../../lib/data/country-states"
import { useDeleteTaxRegionAction } from "../../hooks"

interface TaxRegionCardProps extends ComponentPropsWithoutRef<"div"> {
  taxRegion: HttpTypes.AdminTaxRegion
  variant?: "country" | "province"
}

/**
 * A tax region's name, and why it reads wrong when its province is not part
 * of its country.
 */
const useTaxRegionName = (taxRegion: HttpTypes.AdminTaxRegion) => {
  const { t } = useTranslation()
  const { country_code, province_code } = taxRegion

  const country = getCountryByIso2(country_code)
  const province = getProvinceByIso2(province_code)

  let name = "N/A"
  let misconfiguredSublevelTooltip: string | null = null

  if (province || province_code) {
    name = province ? province : province_code!.toUpperCase()
  } else if (country || country_code) {
    name = country ? country.display_name : country_code!.toUpperCase()
  }

  if (
    country_code &&
    province_code &&
    !isProvinceInCountry(country_code, province_code)
  ) {
    name = province_code.toUpperCase()
    misconfiguredSublevelTooltip = t(
      "taxRegions.fields.sublevels.tooltips.notPartOfCountry",
      {
        country: country?.display_name,
        province: province_code.toUpperCase(),
      }
    )
  }

  return { name, country, misconfiguredSublevelTooltip }
}

/** The region's flag (a country) or a pin (a province). */
const TaxRegionAvatar = ({
  taxRegion,
  size,
}: {
  taxRegion: HttpTypes.AdminTaxRegion
  size: "small" | "large"
}) => {
  const { country_code, province_code } = taxRegion
  const country = getCountryByIso2(country_code)

  return (
    <IconAvatar size={size}>
      {country_code && !province_code ? (
        <div
          className={clx(
            "flex size-fit items-center justify-center overflow-hidden rounded-[1px]",
            {
              "rounded-sm": size === "large",
            }
          )}
        >
          <ReactCountryFlag
            countryCode={country_code}
            svg
            style={
              size === "small"
                ? { width: "12px", height: "9px" }
                : { width: "16px", height: "12px" }
            }
            aria-label={country?.display_name}
          />
        </div>
      ) : (
        <MapPin className="text-ui-fg-subtle" />
      )}
    </IconAvatar>
  )
}

const MisconfiguredSublevel = ({ tooltip }: { tooltip: string | null }) =>
  tooltip ? (
    <Tooltip content={tooltip}>
      <ExclamationCircle className="text-ui-tag-orange-icon" />
    </Tooltip>
  ) : null

/**
 * Pagly: what a tax region's detail page shows in its page header (its flag,
 * name, warnings and "…" menu), once the first card's title row. Each detail
 * page passes these to its own `PageHeader`.
 */
export const useTaxRegionHeader = (taxRegion: HttpTypes.AdminTaxRegion) => {
  const { t } = useTranslation()
  const { name, misconfiguredSublevelTooltip } = useTaxRegionName(taxRegion)

  const hasDefaultRate = taxRegion.tax_rates.some((tr) => tr.is_default)

  const leading = <TaxRegionAvatar taxRegion={taxRegion} size="large" />

  const badges: ReactNode =
    misconfiguredSublevelTooltip || !hasDefaultRate ? (
      <>
        <MisconfiguredSublevel tooltip={misconfiguredSublevelTooltip} />
        {!hasDefaultRate && (
          <Tooltip content={t("taxRegions.fields.noDefaultRate.tooltip")}>
            <Badge color="orange" size="2xsmall" className="cursor-default">
              {t("taxRegions.fields.noDefaultRate.label")}
            </Badge>
          </Tooltip>
        )}
      </>
    ) : undefined

  const menu = (
    <TaxRegionActions
      taxRegion={taxRegion}
      showCreateDefaultTaxRate={!hasDefaultRate}
    />
  )

  return { leading, title: name, badges, menu }
}

export const TaxRegionCard = ({
  taxRegion,
  variant = "country",
}: TaxRegionCardProps) => {
  const { id } = taxRegion
  const { name, misconfiguredSublevelTooltip } = useTaxRegionName(taxRegion)

  return (
    <Link
      to={variant === "country" ? `${id}` : `provinces/${id}`}
      data-link="true"
      className="group block"
    >
      <div className="group-data-[link=true]:hover:bg-ui-bg-base-hover transition-fg flex flex-col justify-between gap-y-4 px-6 py-3 md:flex-row md:items-center md:gap-y-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-x-4">
            <TaxRegionAvatar taxRegion={taxRegion} size="small" />
            <div>
              <Text size="small" weight="plus" leading="compact">
                {name}
              </Text>
            </div>
          </div>
          <div className="flex size-fit items-center gap-x-2 md:hidden">
            <MisconfiguredSublevel tooltip={misconfiguredSublevelTooltip} />
            <TaxRegionActions taxRegion={taxRegion} />
          </div>
        </div>

        <div className="hidden size-fit items-center gap-x-2 md:flex">
          <MisconfiguredSublevel tooltip={misconfiguredSublevelTooltip} />
          <TaxRegionActions taxRegion={taxRegion} />
        </div>
      </div>
    </Link>
  )
}

const TaxRegionActions = ({
  taxRegion,
  showCreateDefaultTaxRate,
}: {
  taxRegion: HttpTypes.AdminTaxRegion
  showCreateDefaultTaxRate?: boolean
}) => {
  const { t } = useTranslation()

  const hasParent = !!taxRegion.parent_id

  const to = hasParent
    ? `/settings/tax-regions/${taxRegion.parent_id}`
    : undefined
  const handleDelete = useDeleteTaxRegionAction({ taxRegion, to })

  return (
    <ActionMenu
      groups={[
        ...(showCreateDefaultTaxRate
          ? [
              {
                actions: [
                  {
                    icon: <Plus />,
                    label: t("taxRegions.fields.defaultTaxRate.action"),
                    to: `tax-rates/create`,
                  },
                ],
              },
            ]
          : []),
        {
          actions: [
            !hasParent && {
              icon: <PencilSquare />,
              label: t("actions.edit"),
              to: `/settings/tax-regions/${taxRegion.id}/edit`,
            },
            {
              icon: <Trash />,
              label: t("actions.delete"),
              onClick: handleDelete,
            },
          ].filter(Boolean) as unknown as Action[],
        },
      ]}
    />
  )
}
