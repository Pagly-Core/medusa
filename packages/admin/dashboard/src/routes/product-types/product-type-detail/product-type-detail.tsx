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
import { useProductType } from "../../../hooks/api/product-types"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { ProductTypeHeaderMenu } from "./components/product-type-header-menu"
import { ProductTypeProductSection } from "./components/product-type-product-section"
import { ConfigurableProductTypeProductSection } from "./components/product-type-product-section/configurable-product-type-product-section"
import { productTypeLoader } from "./loader"

export const ProductTypeDetail = () => {
  const { id } = useParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")
  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof productTypeLoader>
  >

  const { product_type, isPending, isError, error } = useProductType(
    id!,
    undefined,
    {
      initialData,
    }
  )

  if (isPending || !product_type) {
    return <SingleColumnPageSkeleton sections={2} showJSON showMetadata />
  }

  if (isError) {
    throw error
  }

  // Pagly: the general card held only the name and the menu: both are the header now.
  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={product_type.value}
        menu={<ProductTypeHeaderMenu productType={product_type} />}
      />
      <LayoutComposer
        widgetsZonePrefix="product_type.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={product_type}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="ProductTypeProductSection">
                {isViewConfigEnabled ? (
                  <ConfigurableProductTypeProductSection
                    productType={product_type}
                  />
                ) : (
                  <ProductTypeProductSection productType={product_type} />
                )}
              </LayoutComposer.Entry>
              {detailPageDefaultEntries(product_type, { permissions: false })}
            </>
          ),
        }}
      />
    </div>
  )
}
