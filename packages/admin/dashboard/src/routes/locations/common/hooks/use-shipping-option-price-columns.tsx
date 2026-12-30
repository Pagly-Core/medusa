import { HttpTypes } from "@medusajs/types"
import { ColumnDef } from "@tanstack/react-table"
import { TFunction } from "i18next"
import { useMemo } from "react"
import { FieldPath, FieldValues } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { IncludesTaxTooltip } from "../../../../components/common/tax-badge/tax-badge"
import {
  createDataGridHelper,
  DataGrid,
} from "../../../../components/data-grid"
import { PRICE_COLUMN_WIDTH } from "../../../../components/data-grid/helpers/create-data-grid-price-columns"
import { useHiddenRegionIds } from "../../../../components/data-grid/helpers/get-price-column-regions"
// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import { amountIn } from "../../../../components/data-grid/numbers"
import { FieldContext } from "../../../../components/data-grid/types"
import { ShippingOptionPriceCell } from "../components/shipping-option-price-cell"
import { currencyPricePreference, regionPricePreference } from "../../../../lib/price-preferences"

const columnHelper = createDataGridHelper()

export const useShippingOptionPriceColumns = ({
  name,
  currencies = [],
  regions = [],
  regionIdsWithPrices,
  pricePreferences = [],
}: {
  name: string
  currencies?: string[]
  regions?: HttpTypes.AdminRegion[]
  /**
   * Regions the shipping option already prices: their columns always show.
   */
  regionIdsWithPrices?: string[]
  pricePreferences?: HttpTypes.AdminPricePreference[]
}) => {
  const { t } = useTranslation()

  const hiddenRegionIds = useHiddenRegionIds({
    currencies,
    regions,
    regionIdsWithPrices,
  })

  return useMemo(() => {
    return [
      columnHelper.column({
        id: "name",
        name: t("fields.name"),
        disableHiding: true,
        header: t("fields.name"),
        cell: (context) => {
          return (
            <DataGrid.ReadonlyCell context={context}>
              {name}
            </DataGrid.ReadonlyCell>
          )
        },
      }),
      ...createDataGridPriceColumns({
        currencies,
        regions,
        hiddenRegionIds,
        pricePreferences,
        getFieldName: (context, value) => {
          if (context.column.id?.startsWith("currency_prices")) {
            return `currency_prices.${value}`
          }

          return `region_prices.${value}`
        },
        t,
      }),
    ]
  }, [t, currencies, regions, hiddenRegionIds, pricePreferences, name])
}

type CreateDataGridPriceColumnsProps<
  TData,
  TFieldValues extends FieldValues
> = {
  currencies?: string[]
  regions?: HttpTypes.AdminRegion[]
  /**
   * Regions whose column starts hidden (the View menu can show it). See
   * `getHiddenRegionIds`.
   */
  hiddenRegionIds?: string[]
  pricePreferences?: HttpTypes.AdminPricePreference[]
  getFieldName: (
    context: FieldContext<TData>,
    value: string
  ) => FieldPath<TFieldValues> | null
  t: TFunction
}

export const createDataGridPriceColumns = <
  TData,
  TFieldValues extends FieldValues
>({
  currencies,
  regions,
  hiddenRegionIds,
  pricePreferences,
  getFieldName,
  t,
}: CreateDataGridPriceColumnsProps<TData, TFieldValues>): ColumnDef<
  TData,
  unknown
>[] => {
  const columnHelper = createDataGridHelper<TData, TFieldValues>()

  return [
    ...(currencies?.map((currency) => {
      const preference = currencyPricePreference(pricePreferences, currency)

      const translatedCurrencyName = t("fields.priceTemplate", {
        regionOrCurrency: currency.toUpperCase(),
      })

      return columnHelper.column({
        id: `currency_prices.${currency}`,
        name: t("fields.priceTemplate", {
          regionOrCurrency: currency.toUpperCase(),
        }),
        field: (context) => {
          return getFieldName(context, currency)
        },
        type: "number",
        size: PRICE_COLUMN_WIDTH,
        number: amountIn(currency),
        header: () => (
          <div className="flex w-full items-center justify-between gap-3">
            <span className="truncate" title={translatedCurrencyName}>
              {translatedCurrencyName}
            </span>
            <IncludesTaxTooltip includesTax={preference?.is_tax_inclusive} />
          </div>
        ),
        cell: (context) => {
          return (
            <ShippingOptionPriceCell
              type="currency"
              header={translatedCurrencyName}
              code={currency}
              context={context}
            />
          )
        },
      })
    }) ?? []),
    ...(regions?.map((region) => {
      const preference = regionPricePreference(pricePreferences, region)

      const translatedRegionName = t("fields.priceTemplate", {
        regionOrCurrency: region.name,
      })

      return columnHelper.column({
        id: `region_prices.${region.id}`,
        hiddenByDefault: hiddenRegionIds?.includes(region.id),
        name: t("fields.priceTemplate", {
          regionOrCurrency: region.name,
        }),
        field: (context) => {
          return getFieldName(context, region.id)
        },
        type: "number",
        size: PRICE_COLUMN_WIDTH,
        number: amountIn(region.currency_code),
        header: () => (
          <div className="flex w-full items-center justify-between gap-3">
            <span className="truncate" title={translatedRegionName}>
              {translatedRegionName}
            </span>
            <IncludesTaxTooltip includesTax={preference?.is_tax_inclusive} />
          </div>
        ),
        cell: (context) => {
          const currency = currencies?.find((c) => c === region.currency_code)
          if (!currency) {
            return null
          }

          return (
            <ShippingOptionPriceCell
              type="region"
              header={translatedRegionName}
              code={region.currency_code}
              context={context}
            />
          )
        },
      })
    }) ?? []),
  ]
}
