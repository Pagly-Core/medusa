import { HttpTypes } from "@medusajs/types"
import { Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { richTextToPlain } from "../../../../../components/inputs/rich-text-input"
import { useStore } from "../../../../../hooks/api/store"
import { useStorefrontHref } from "../../../../../lib/storefront"
import { CardHeading } from "../card-parts"

/** Search engines cut a description at about this many characters. */
const SNIPPET_LENGTH = 155

/** The store's host for a result's address line ("salvajes.com"). */
export const searchHost = (href: string | undefined) => {
  if (!href) return null
  try {
    return new URL(href).host.replace(/^www\./, "")
  } catch {
    return null
  }
}

export const searchSnippet = (description: string | null | undefined) => {
  const text = (richTextToPlain(description ?? "") ?? "").replace(/\s+/g, " ").trim()
  return text.length > SNIPPET_LENGTH
    ? `${text.slice(0, SNIPPET_LENGTH).replace(/\s+\S*$/, "")}...`
    : text
}

/**
 * Pagly: Cómo se ve en Google. The product as a search result: the store's
 * address and the product's path, its name with the store's, and the start
 * of its description. The pencil edits the name and description.
 */
export const ProductSearchPreview = ({
  product,
}: {
  product: HttpTypes.AdminProduct
}) => {
  const { t } = useTranslation()
  const { store } = useStore()
  const href = useStorefrontHref()(
    `/products/${encodeURIComponent(product.handle)}`
  )
  const host = searchHost(href)
  const snippet = searchSnippet(product.description)

  return (
    <Container className="divide-y p-0" data-part="search-preview">
      <CardHeading
        title={t("products.page.search.title")}
        editTo="edit"
        editLabel={t("products.page.search.edit")}
      />
      <div className="p-5">
        <div className="flex flex-col gap-y-1 rounded-lg border border-[#e4e4e4] p-[15px]">
          <Text size="xsmall" className="text-ui-fg-subtle">
            {[host, t("products.domain"), product.handle]
              .filter(Boolean)
              .join(" > ")}
          </Text>
          <span className="text-[18px] leading-6 text-[#1871d7]">
            {store?.name
              ? t("products.page.search.titleWithStore", {
                  product: product.title,
                  store: store.name,
                })
              : product.title}
          </span>
          {snippet && (
            <Text size="small" className="text-ui-fg-base">
              {snippet}
            </Text>
          )}
        </div>
      </div>
    </Container>
  )
}
