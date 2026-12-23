import { zodResolver } from "@hookform/resolvers/zod"
import { HttpTypes } from "@medusajs/types"
import { Button, Input, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import * as zod from "zod"

import { Form } from "../../../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useUpdateProduct } from "../../../../../hooks/api/products"
import {
  PRODUCT_SEO_KEY,
  PRODUCT_SEO_LIMITS,
  productSearchTexts,
  productSeoMetadata,
  productSeoOf,
} from "../../../../../lib/product-seo"
import {
  SearchResult,
  searchSnippet,
  useProductSearchResult,
} from "../../../product-detail/components/product-search-preview"

const ProductSeoSchema = zod.object({
  title: zod.string().trim().max(PRODUCT_SEO_LIMITS.title),
  description: zod.string().trim().max(PRODUCT_SEO_LIMITS.description),
})

/** How much of a text's limit it takes, red once it's over. */
const Count = ({ value, max }: { value: string; max: number }) => {
  const length = value.trim().length

  return (
    <Text
      size="small"
      leading="compact"
      className={clx(
        "tabular-nums",
        length > max ? "text-ui-fg-error" : "text-ui-fg-muted"
      )}
    >
      {`${length}/${max}`}
    </Text>
  )
}

/**
 * Pagly: a product's SEO title and description, under the result as Google
 * would show it with them. A blank text means the product's own is used:
 * its placeholder shows which. Saving writes them to the product's metadata.
 */
export const ProductSeoForm = ({
  product,
}: {
  product: HttpTypes.AdminProduct
}) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const seo = productSeoOf(product.metadata)

  const form = useForm<zod.input<typeof ProductSeoSchema>>({
    defaultValues: {
      title: seo.title ?? "",
      description: seo.description ?? "",
    },
    resolver: zodResolver(ProductSeoSchema),
  })

  const [title = "", description = ""] = useWatch({
    control: form.control,
    name: ["title", "description"],
  })

  const own = productSearchTexts({ ...product, metadata: null })
  const result = useProductSearchResult(
    product.handle,
    productSearchTexts({
      ...product,
      metadata: { [PRODUCT_SEO_KEY]: { title, description } },
    })
  )

  const { mutateAsync, isPending } = useUpdateProduct(product.id)

  const handleSubmit = form.handleSubmit(async (values) => {
    await mutateAsync(
      { metadata: productSeoMetadata(values) },
      {
        onSuccess: () => {
          toast.success(
            t("products.edit.successToast", { title: product.title })
          )
          handleSuccess()
        },
        onError: (e) => {
          toast.error(e.message)
        },
      }
    )
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          <div className="rounded-lg border border-[#e4e4e4] p-[15px]">
            <SearchResult {...result} />
          </div>
          <Form.Field
            control={form.control}
            name="title"
            render={({ field }) => (
              <Form.Item>
                <div className="flex items-center justify-between gap-x-2">
                  <Form.Label>{t("products.page.search.seoTitle")}</Form.Label>
                  <Count value={field.value} max={PRODUCT_SEO_LIMITS.title} />
                </div>
                <Form.Control>
                  <Input {...field} placeholder={own.title} />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
          <Form.Field
            control={form.control}
            name="description"
            render={({ field }) => (
              <Form.Item>
                <div className="flex items-center justify-between gap-x-2">
                  <Form.Label>
                    {t("products.page.search.seoDescription")}
                  </Form.Label>
                  <Count
                    value={field.value}
                    max={PRODUCT_SEO_LIMITS.description}
                  />
                </div>
                <Form.Control>
                  <Textarea
                    {...field}
                    rows={5}
                    placeholder={searchSnippet(own.description)}
                  />
                </Form.Control>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
