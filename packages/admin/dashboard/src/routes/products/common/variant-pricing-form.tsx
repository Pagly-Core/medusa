import { HttpTypes } from "@medusajs/types"
import { Tooltip } from "@medusajs/ui"
import { useMemo } from "react"
import { UseFormReturn, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import {
  DataGrid,
  createDataGridHelper,
  createDataGridPriceColumns,
  getRegionIdsWithPrices,
  useHiddenRegionIds,
} from "../../../components/data-grid"
import { useRouteModal } from "../../../components/modals/index"
import { usePricePreferences } from "../../../hooks/api/price-preferences"
import { useRegions } from "../../../hooks/api/regions.tsx"
import { useStore } from "../../../hooks/api/store"
/** Variants and their prices, by currency or region. */
type VariantPrices = {
  variants: { prices?: Record<string, string | number | undefined> }[]
}

type VariantPricingFormProps = {
  form: UseFormReturn<VariantPrices>
}

export const VariantPricingForm = ({ form }: VariantPricingFormProps) => {
  const { store } = useStore()
  const { regions } = useRegions({ limit: 9999 })
  const { price_preferences: pricePreferences } = usePricePreferences({})

  const { setCloseOnEscape } = useRouteModal()

  const regionIdsWithPrices = getRegionIdsWithPrices(
    (form.formState.defaultValues?.variants ?? []).map(
      (v) => v?.prices as Record<string, unknown> | undefined
    ),
    regions ?? []
  )

  const columns = useVariantPriceGridColumns({
    currencies: store?.supported_currencies,
    regions,
    regionIdsWithPrices,
    pricePreferences,
  })

  const variants = useWatch({
    control: form.control,
    name: "variants",
  }) as any

  return (
    <DataGrid
      columns={columns}
      data={variants}
      state={form}
      /**
       * Which region columns start hidden depends on the store's currencies:
       * wait for them so no column shows and then hides.
       */
      isLoading={!store || !regions}
      onEditingChange={(editing) => setCloseOnEscape(!editing)}
    />
  )
}

const columnHelper = createDataGridHelper<
  HttpTypes.AdminProductVariant,
  VariantPrices
>()

const useVariantPriceGridColumns = ({
  currencies = [],
  regions = [],
  regionIdsWithPrices,
  pricePreferences = [],
}: {
  currencies?: HttpTypes.AdminStore["supported_currencies"]
  regions?: HttpTypes.AdminRegion[]
  regionIdsWithPrices?: string[]
  pricePreferences?: HttpTypes.AdminPricePreference[]
}) => {
  const { t } = useTranslation()

  const hiddenRegionIds = useHiddenRegionIds({
    currencies: currencies.map((c) => c.currency_code),
    regions,
    regionIdsWithPrices,
  })

  return useMemo(() => {
    return [
      columnHelper.column({
        id: t("fields.title"),
        header: t("fields.title"),
        cell: (context) => {
          const entity = context.row.original
          return (
            <DataGrid.ReadonlyCell context={context}>
              <div className="flex h-full w-full items-center gap-x-2 overflow-hidden">
                <Tooltip content={entity.title}>
                  <span className="truncate">{entity.title}</span>
                </Tooltip>
              </div>
            </DataGrid.ReadonlyCell>
          )
        },
        disableHiding: true,
      }),
      ...createDataGridPriceColumns<
        HttpTypes.AdminProductVariant,
        VariantPrices
      >({
        currencies: currencies.map((c) => c.currency_code),
        regions,
        hiddenRegionIds,
        pricePreferences,
        getFieldName: (context, value) => {
          if (context.column.id?.startsWith("currency_prices")) {
            return `variants.${context.row.index}.prices.${value}`
          }
          return `variants.${context.row.index}.prices.${value}`
        },
        t,
      }),
    ]
  }, [t, currencies, regions, hiddenRegionIds, pricePreferences])
}
