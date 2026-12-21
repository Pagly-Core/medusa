import { CORE_LAYOUT_IDS } from "@medusajs/admin-shared"
import { StatusBadge } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useLoaderData, useParams } from "react-router-dom"
import { useProductCategory } from "../../../hooks/api/categories"
import { getIsActiveProps, getIsInternalProps } from "../common/utils"
import { CategoryGeneralSection } from "./components/category-general-section"
import { CategoryHeaderMenu } from "./components/category-header-menu"
import { CategoryOrganizeSection } from "./components/category-organize-section"
import { CategoryProductSection } from "./components/category-product-section"
import { ConfigurableCategoryProductSection } from "./components/category-product-section/configurable-category-product-section"
import { categoryLoader } from "./loader"

import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import {
  LayoutComposer,
  detailPageDefaultEntries,
} from "../../../components/layout-composer"
import {
  PAGE_HEADER_CLASSES,
  PageHeader,
} from "../../../components/layout/pagly-page"
import { useFeatureFlag } from "../../../providers/feature-flag-provider"

export const CategoryDetail = () => {
  const { t } = useTranslation()
  const { id } = useParams()
  const isViewConfigEnabled = useFeatureFlag("view_configurations")

  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof categoryLoader>
  >

  const { product_category, isLoading, isError, error } = useProductCategory(
    id!,
    undefined,
    {
      initialData,
    }
  )

  if (isLoading || !product_category) {
    return (
      <TwoColumnPageSkeleton mainSections={2} sidebarSections={1} showJSON />
    )
  }

  if (isError) {
    throw error
  }

  const activeProps = getIsActiveProps(product_category.is_active, t)
  const internalProps = getIsInternalProps(product_category.is_internal, t)

  return (
    <div className={PAGE_HEADER_CLASSES.page}>
      <PageHeader
        title={product_category.name}
        badges={
          <>
            <StatusBadge color={activeProps.color}>
              {activeProps.label}
            </StatusBadge>
            <StatusBadge color={internalProps.color}>
              {internalProps.label}
            </StatusBadge>
          </>
        }
        menu={<CategoryHeaderMenu category={product_category} />}
      />
      <LayoutComposer
        widgetsZonePrefix="product_category.details"
        preferredLayoutId={CORE_LAYOUT_IDS.TWO_COLUMN}
        data={product_category}
        sections={{
          main: (
            <>
              <LayoutComposer.Entry id="CategoryGeneralSection">
                <CategoryGeneralSection category={product_category} />
              </LayoutComposer.Entry>
              <LayoutComposer.Entry id="CategoryProductSection">
                {isViewConfigEnabled ? (
                  <ConfigurableCategoryProductSection
                    category={product_category}
                  />
                ) : (
                  <CategoryProductSection category={product_category} />
                )}
              </LayoutComposer.Entry>
              {/* Pagly: metadata is edited through metaobjects, not as raw keys. */}
              {detailPageDefaultEntries(product_category, { metadata: false })}
            </>
          ),
          side: (
            <>
              <LayoutComposer.Entry id="CategoryOrganizeSection">
                <CategoryOrganizeSection category={product_category} />
              </LayoutComposer.Entry>
            </>
          ),
        }}
      />
    </div>
  )
}
