import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { useLoaderData, useParams } from "react-router-dom"

import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useProductOptionValue } from "../../../hooks/api"
import { productOptionValueLoader } from "./loader.ts"
import { ProductOptionValueHeaderMenu } from "./components/product-option-value-header-menu"

export const ProductOptionValueDetail = () => {
  const { id, value_id } = useParams()

  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof productOptionValueLoader>
  >

  const { product_option_value, isLoading, isError, error } =
    useProductOptionValue(id!, value_id!, undefined, {
      initialData,
    })

  if (isLoading || !product_option_value) {
    return <SingleColumnPageSkeleton sections={1} showJSON showMetadata />
  }

  if (isError) {
    throw error
  }

  // Pagly: the general card held only the value and the menu: both are the header now.
  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={product_option_value.value}
        menu={
          <ProductOptionValueHeaderMenu
            optionId={id!}
            productOptionValue={product_option_value}
          />
        }
      />
      <LayoutComposer
        widgetsZonePrefix="product_option_value.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={product_option_value}
        sections={{
          main: (
            <>
              {detailPageDefaultEntries(product_option_value, {
                permissions: false,
              })}
            </>
          ),
        }}
      />
    </div>
  )
}
