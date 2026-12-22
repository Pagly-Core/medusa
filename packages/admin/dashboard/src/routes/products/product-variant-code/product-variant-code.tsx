import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useLoaderData, useParams, useSearchParams } from "react-router-dom"

import { RouteDrawer } from "../../../components/modals"
import { useProductVariant } from "../../../hooks/api/products"
import { editProductVariantLoader } from "../../product-variants/product-variant-edit/loader"
import { VariantCodeForm } from "./components/variant-code-form"

/**
 * Pagly: the drawer behind the SKU and barcode pencils of a product in one
 * version. It asks for that one value (`?field=sku` or `?field=barcode`), so a
 * scanner can fill it in and save it.
 */
export const ProductVariantCode = () => {
  const initialData = useLoaderData() as Awaited<
    ReturnType<typeof editProductVariantLoader>
  >
  const { t } = useTranslation()
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const isSku = searchParams.get("field") === "sku"

  const { variant, isError, error } = useProductVariant(
    id!,
    searchParams.get("variant_id")!,
    undefined,
    { initialData }
  )

  if (isError) {
    throw error
  }

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>
            {isSku
              ? t("products.page.variants.editSku")
              : t("products.page.variants.editBarcode")}
          </Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {variant && (
        <VariantCodeForm productId={id!} variant={variant} isSku={isSku} />
      )}
    </RouteDrawer>
  )
}
