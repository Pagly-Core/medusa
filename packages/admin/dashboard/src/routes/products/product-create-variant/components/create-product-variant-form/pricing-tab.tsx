import { useMemo } from "react"
import { UseFormReturn, useWatch } from "react-hook-form"
import { HttpTypes } from "@medusajs/types"
import { useTranslation } from "react-i18next"
import { z } from "zod"

import { CreateProductVariantSchema } from "./constants"
import { useRegions, useStore } from "../../../../../hooks/api"
import { usePricePreferences } from "../../../../../hooks/api/price-preferences"
import { useRouteModal } from "../../../../../components/modals"
import {
  createDataGridHelper,
  createDataGridPriceColumns,
  DataGrid,
  getRegionIdsWithPrices,
  useHiddenRegionIds,
} from "../../../../../components/data-grid"

type PricingTabProps = {
  form: UseFormReturn<z.infer<typeof CreateProductVariantSchema>>
}

function PricingTab({ form }: PricingTabProps) {
  const { store } = useStore()
  const { regions } = useRegions({ limit: 9999 })
  const { price_preferences: pricePreferences } = usePricePreferences({})

  const { setCloseOnEscape } = useRouteModal()

  const regionIdsWithPrices = getRegionIdsWithPrices(
    [form.formState.defaultValues?.prices as Record<string, unknown>],
    regions ?? []
  )

  const columns = useVariantPriceGridColumns({
    currencies: store?.supported_currencies,
    regions,
    regionIdsWithPrices,
    pricePreferences,
  })

  const variant = useWatch({
    control: form.control,
  }) as any

  return (
    <DataGrid
      columns={columns}
      data={[variant]}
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
  z.infer<typeof CreateProductVariantSchema>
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
                <span className="truncate">{entity.title}</span>
              </div>
            </DataGrid.ReadonlyCell>
          )
        },
        disableHiding: true,
      }),
      ...createDataGridPriceColumns<
        HttpTypes.AdminProductVariant,
        z.infer<typeof CreateProductVariantSchema>
      >({
        currencies: currencies.map((c) => c.currency_code),
        regions,
        hiddenRegionIds,
        pricePreferences,
        getFieldName: (context, value) => {
          if (context.column.id?.startsWith("currency_prices")) {
            return `prices.${value}`
          }
          return `prices.${value}`
        },
        t,
      }),
    ]
  }, [t, currencies, regions, hiddenRegionIds, pricePreferences])
}

export default PricingTab
