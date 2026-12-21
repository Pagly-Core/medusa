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
import { useProductOption } from "../../../hooks/api"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"
import { productOptionLoader } from "./loader.ts"
import { ProductOptionGeneralSection } from "./components/product-option-general-section"
import { ProductOptionHeaderMenu } from "./components/product-option-header-menu"
import { ProductOptionProductSection } from "./components/product-option-product-section"
import { ConfigurableProductOptionProductSection } from "./components/product-option-product-section/configurable-product-option-product-section"
import { ProductOptionValuesSection } from "./components/product-option-values-section"
import { ConfigurableProductOptionValuesSection } from "./components/product-option-values-section/configurable-product-option-values-section"

export const ProductOptionDetail = () => {
  const { id } = useParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof productOptionLoader>
  >

  const { product_option, isLoading, isError, error } = useProductOption(
    id!,
    { fields: "-products" },
    {
      initialData,
    }
  )

  if (isLoading || !product_option) {
    return <SingleColumnPageSkeleton sections={2} showJSON showMetadata />
  }

  if (isError) {
    throw error
  }

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={product_option.title}
        menu={<ProductOptionHeaderMenu productOption={product_option} />}
      />
      <LayoutComposer
        widgetsZonePrefix="product_option.details"
        preferredLayoutId={CORE_LAYOUT_IDS.SINGLE_COLUMN}
        data={product_option}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="ProductOptionGeneralSection">
                <ProductOptionGeneralSection productOption={product_option} />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="ProductOptionValuesSection">
                {isViewConfigEnabled ? (
                  <ConfigurableProductOptionValuesSection
                    productOption={product_option}
                  />
                ) : (
                  <ProductOptionValuesSection productOption={product_option} />
                )}
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="ProductOptionProductSection">
                {isViewConfigEnabled ? (
                  <ConfigurableProductOptionProductSection
                    productOptionId={product_option.id}
                  />
                ) : (
                  <ProductOptionProductSection
                    productOptionId={product_option.id}
                  />
                )}
              </LayoutComposer.Entry>
              {detailPageDefaultEntries(product_option, { permissions: false })}
            </>
          ),
        }}
      />
    </div>
  )
}
