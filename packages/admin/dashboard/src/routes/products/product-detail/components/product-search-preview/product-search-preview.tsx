import { HttpTypes } from "@medusajs/types"
import { Container, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { useStore } from "../../../../../hooks/api/store"
import { productSearchTexts } from "../../../../../lib/product-seo"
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

/** A description as a result shows it: cut at a word, about where Google cuts it. */
export const searchSnippet = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length > SNIPPET_LENGTH
    ? `${line.slice(0, SNIPPET_LENGTH).replace(/\s+\S*$/, "")}...`
    : line
}

export type SearchResultLines = {
  address: string
  title: string
  snippet: string
}

/**
 * Pagly: the lines of a search result for a product given these texts: the
 * store's address and the product's path, the title with the store's name,
 * and the start of the description.
 */
export const useProductSearchResult = (
  handle: string,
  texts: { title: string; description: string }
): SearchResultLines => {
  const { t } = useTranslation()
  const { store } = useStore()
  const href = useStorefrontHref()(`/products/${encodeURIComponent(handle)}`)

  return {
    address: [searchHost(href), t("products.domain"), handle]
      .filter(Boolean)
      .join(" > "),
    title: store?.name
      ? t("products.page.search.titleWithStore", {
          product: texts.title,
          store: store.name,
        })
      : texts.title,
    snippet: searchSnippet(texts.description),
  }
}

/** Pagly: a result as Google draws it. */
export const SearchResult = ({
  address,
  title,
  snippet,
}: SearchResultLines) => (
  <div
    className="flex flex-col gap-y-1 rounded-lg border border-[#e4e4e4] p-[15px]"
    data-part="search-result"
  >
    <Text size="xsmall" className="text-ui-fg-subtle">
      {address}
    </Text>
    <span className="text-[18px] leading-6 text-[#1871d7]">{title}</span>
    {snippet && (
      <Text size="small" className="text-ui-fg-base">
        {snippet}
      </Text>
    )}
  </div>
)

/**
 * Pagly: Cómo se ve en Google. The product as a search result, from the
 * texts search engines are given for it (productSearchTexts): its SEO
 * texts, else its name and its subtitle or description. The pencil edits
 * the SEO texts.
 */
export const ProductSearchPreview = ({
  product,
}: {
  product: HttpTypes.AdminProduct
}) => {
  const { t } = useTranslation()
  const result = useProductSearchResult(
    product.handle,
    productSearchTexts(product)
  )

  return (
    <Container className="divide-y p-0" data-part="search-preview">
      <CardHeading
        title={t("products.page.search.title")}
        editTo="seo"
        editLabel={t("products.page.search.edit")}
      />
      <div className="p-5">
        <SearchResult {...result} />
      </div>
    </Container>
  )
}
