import type { ReactNode } from "react"
import { HttpTypes } from "@medusajs/types"
import { ColumnDef, CellContext } from "@tanstack/react-table"
import { TFunction } from "i18next"
import { FieldPath, FieldValues } from "react-hook-form"
import { IncludesTaxTooltip } from "../../common/tax-badge/tax-badge"
import { DataGridReadonlyCell } from "../components/data-grid-readonly-cell"
import { DataGridCurrencyCell } from "../components/data-grid-currency-cell"
// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import { amountIn } from "../numbers"
import { FieldContext } from "../types"
import { createDataGridHelper } from "./create-data-grid-column-helper"
import { currencyPricePreference, regionPricePreference } from "../../../lib/price-preferences"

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
  isReadyOnly?: (context: FieldContext<TData>) => boolean
  renderPriceCell?: (
    code: string,
    context: CellContext<TData, any>
  ) => ReactNode
  getFieldName: (
    context: FieldContext<TData>,
    value: string
  ) => FieldPath<TFieldValues> | null
  t: TFunction
}

/**
 * Pagly: a price column's width. On a phone, where fields are 16px,
 * "124.900,00" is cut in the 150px of the other columns: beside it go its
 * symbol, its mark and its button.
 */
export const PRICE_COLUMN_WIDTH = 200

export const createDataGridPriceColumns = <
  TData,
  TFieldValues extends FieldValues
>({
  currencies,
  regions,
  hiddenRegionIds,
  pricePreferences,
  isReadyOnly,
  renderPriceCell,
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
          const isReadyOnlyValue = isReadyOnly?.(context)

          if (isReadyOnlyValue) {
            return null
          }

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
          if (isReadyOnly?.(context)) {
            return <DataGridReadonlyCell context={context} />
          }

          return renderPriceCell ? (
            renderPriceCell(currency, context)
          ) : (
            <DataGridCurrencyCell code={currency} context={context} />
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
          const isReadyOnlyValue = isReadyOnly?.(context)

          if (isReadyOnlyValue) {
            return null
          }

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
          if (isReadyOnly?.(context)) {
            return <DataGridReadonlyCell context={context} />
          }

          const currency = currencies?.find((c) => c === region.currency_code)
          if (!currency) {
            return null
          }

          return renderPriceCell ? (
            renderPriceCell(region.currency_code, context)
          ) : (
            <DataGridCurrencyCell
              code={region.currency_code}
              context={context}
            />
          )
        },
      })
    }) ?? []),
  ]
}
