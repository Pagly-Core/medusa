import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { RouteDrawer } from "../../../components/modals"
import { useProduct } from "../../../hooks/api/products"
import { ProductSeoForm } from "./components/product-seo-form"

/** What the drawer reads: the product's texts, its handle for the address line, and the metadata its SEO texts live in. */
const PRODUCT_SEO_FIELDS = "id,title,handle,subtitle,description,metadata"

/**
 * Pagly: the drawer behind the product page's "Cómo se ve en Google" card,
 * where the product's SEO title and description are written.
 */
export const ProductSeoEdit = () => {
  const { id } = useParams()
  const { t } = useTranslation()

  const { product, isLoading, isError, error } = useProduct(id!, {
    fields: PRODUCT_SEO_FIELDS,
  })

  if (isError) {
    throw error
  }

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("products.page.search.title")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="sr-only">
          {t("products.page.search.drawerDescription")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {!isLoading && product && <ProductSeoForm product={product} />}
    </RouteDrawer>
  )
}
