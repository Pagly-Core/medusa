import { BuildingStorefront } from "@medusajs/icons"
import { AdminStore } from "@medusajs/types"
import { Badge, Container } from "@medusajs/ui"
import { ComponentType } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import {
  Flag,
  SettingsCardHeader,
  SettingsCardRow,
  currencyFlag,
} from "../../../../../components/common/settings-card"
import { useSalesChannel, useStockLocation } from "../../../../../hooks/api"
import { useRegion } from "../../../../../hooks/api/regions"
import { currencyName } from "../../../../../lib/currency-name"
import { useExtension } from "../../../../../providers/extension-provider"

type StoreGeneralSectionProps = {
  store: AdminStore
}

/** What a plugin part in `store.details.content` or `.prices` receives: it renders rows. */
export type StoreRowPartProps = { data: AdminStore }

/**
 * Pagly: the Tienda card (Companion App Figma 9186:651). The store's name and
 * defaults as rows, with the plugin rows in their places: `content` parts
 * (the content language and its country) after the default currency,
 * `prices` parts (how prices show their currency) last. One pencil edits
 * them all in the drawer.
 */
export const StoreGeneralSection = ({ store }: StoreGeneralSectionProps) => {
  const { t, i18n } = useTranslation()
  const { getWidgets } = useExtension()
  const contentParts = getWidgets(
    "store.details.content" as any
  ) as ComponentType<StoreRowPartProps>[]
  const pricesParts = getWidgets(
    "store.details.prices" as any
  ) as ComponentType<StoreRowPartProps>[]

  const { region } = useRegion(
    store.default_region_id!,
    { fields: "id,name,*countries" },
    { enabled: !!store.default_region_id }
  )

  const defaultCurrency = store.supported_currencies?.find((c) => c.is_default)

  const { sales_channel } = useSalesChannel(store.default_sales_channel_id!, {
    enabled: !!store.default_sales_channel_id,
  })

  const { stock_location } = useStockLocation(
    store.default_location_id!,
    { fields: "id,name" },
    { enabled: !!store.default_location_id }
  )

  // A region of one country wears its flag; one of several has none to show.
  const regionCountry =
    region?.countries?.length === 1 ? region.countries[0]?.iso_2 : null
  const currencyCountry = currencyFlag(defaultCurrency?.currency_code)

  return (
    <Container className="divide-y p-0">
      <SettingsCardHeader
        icon={<BuildingStorefront />}
        title={t("store.page.general.title")}
        description={t("store.page.general.description")}
        editTo="edit"
        editLabel={t("store.page.general.editLabel")}
      />
      <SettingsCardRow label={t("fields.name")} testId="fields.name">
        {store.name}
      </SettingsCardRow>
      <SettingsCardRow
        label={t("store.defaultRegion")}
        testId="store.defaultRegion"
      >
        {region ? (
          <>
            {regionCountry && <Flag country={regionCountry} />}
            <span>{region.name}</span>
          </>
        ) : undefined}
      </SettingsCardRow>
      <SettingsCardRow
        label={t("store.defaultCurrency")}
        testId="store.defaultCurrency"
      >
        {defaultCurrency ? (
          <>
            {currencyCountry && <Flag country={currencyCountry} />}
            <Badge size="2xsmall" color="blue">
              {defaultCurrency.currency_code?.toUpperCase()}
            </Badge>
            {/* Pagly: in the admin's language (Pagly-Core/pagly-app#267). */}
            <span>
              {currencyName(
                defaultCurrency.currency_code,
                defaultCurrency.currency?.name,
                i18n.language
              )}
            </span>
          </>
        ) : undefined}
      </SettingsCardRow>
      {contentParts.map((Part, index) => (
        <Part key={index} data={store} />
      ))}
      <SettingsCardRow
        label={t("store.defaultSalesChannel")}
        testId="store.defaultSalesChannel"
      >
        {sales_channel ? (
          <Badge size="2xsmall" asChild>
            <Link to={`/settings/sales-channels/${sales_channel.id}`}>
              {sales_channel.name}
            </Link>
          </Badge>
        ) : undefined}
      </SettingsCardRow>
      <SettingsCardRow
        label={t("store.defaultLocation")}
        testId="store.defaultLocation"
      >
        {stock_location ? (
          <Badge size="2xsmall" asChild>
            <Link to={`/settings/locations/${stock_location.id}`}>
              {stock_location.name}
            </Link>
          </Badge>
        ) : undefined}
      </SettingsCardRow>
      {pricesParts.map((Part, index) => (
        <Part key={index} data={store} />
      ))}
    </Container>
  )
}
