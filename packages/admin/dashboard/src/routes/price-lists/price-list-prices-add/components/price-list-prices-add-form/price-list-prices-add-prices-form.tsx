import { HttpTypes } from "@medusajs/types"
import { useEffect } from "react"
import { UseFormReturn, useWatch } from "react-hook-form"

import { DataGrid } from "../../../../../components/data-grid"
import { useRouteModal } from "../../../../../components/modals"
import { useProducts } from "../../../../../hooks/api/products"
import { NORMAL_PRICE_FIELDS } from "../../../common/above-normal"
import { usePriceListGridColumns } from "../../../common/hooks/use-price-list-grid-columns"
import { PriceListCreateProductVariantsSchema } from "../../../common/schemas"
import { getPriceListRegionIds, isProductRow } from "../../../common/utils"
import { QuantityPriceModal } from "../../../common/components/quantity-price-modal/quantity-price-modal"
import { PriceListPricesAddSchema } from "./schema"

type PriceListPricesAddPricesFormProps = {
  form: UseFormReturn<PriceListPricesAddSchema>
  priceList: HttpTypes.AdminPriceList
  currencies: HttpTypes.AdminStoreCurrency[]
  regions: HttpTypes.AdminRegion[]
  pricePreferences: HttpTypes.AdminPricePreference[]
}

export const PriceListPricesAddPricesForm = ({
  form,
  priceList,
  currencies,
  regions,
  pricePreferences,
}: PriceListPricesAddPricesFormProps) => {
  const ids = useWatch({
    control: form.control,
    name: "product_ids",
  })

  const existingProducts = useWatch({
    control: form.control,
    name: "products",
  })

  const { products, isLoading, isError, error } = useProducts({
    id: ids.map((id) => id.id),
    limit: ids.length,
    // TODO: Remove exclusion once we avoid including unnecessary relations by default in the query config
    fields:
      `title,thumbnail,*variants,${NORMAL_PRICE_FIELDS},-type,-collection,-options,-tags,-images,-sales_channels`,
  })

  const { setValue } = form

  const { setCloseOnEscape } = useRouteModal()

  useEffect(() => {
    if (!isLoading && products) {
      products.forEach((product) => {
        /**
         * If the product already exists in the form, we don't want to overwrite it.
         */
        if (existingProducts?.[product.id] || !product.variants) {
          return
        }

        setValue(`products.${product.id}.variants`, {
          ...product.variants.reduce((variants, variant) => {
            variants[variant.id] = {
              currency_prices: {},
              region_prices: {},
            }
            return variants
          }, {} as PriceListCreateProductVariantsSchema),
        })
      })
    }
  }, [products, existingProducts, isLoading, setValue])

  const columns = usePriceListGridColumns({
    currencies,
    regions,
    regionIdsWithPrices: getPriceListRegionIds(priceList),
    pricePreferences,
  })

  if (isError) {
    throw error
  }

  return (
    <QuantityPriceModal
      form={form}
      type={priceList.type}
      products={products}
      regions={regions}
      pricePreferences={pricePreferences}
    >
      {({ isModalOpen }) => (
        <div className="flex size-full flex-col divide-y overflow-hidden">
          <DataGrid
            isLoading={isLoading}
            columns={columns}
            data={products}
            getSubRows={(row) => {
              if (isProductRow(row) && row.variants) {
                return row.variants
              }
            }}
            state={form}
            onEditingChange={(editing) => setCloseOnEscape(!editing)}
            disableInteractions={isModalOpen}
          />
        </div>
      )}
    </QuantityPriceModal>
  )
}
