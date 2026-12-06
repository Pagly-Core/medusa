/**
 * Pagly: a product's own texts for search engines, what Google shows in
 * place of its name and the start of its subtitle or description. They live
 * in the product's metadata under `PRODUCT_SEO_KEY`, and a product update
 * merges them in without touching the product's other keys.
 *
 * The definition is @pagly/assistant-contract's (product-seo.ts), which
 * core can't import. This is a copy of it: keep the two alike. The spec
 * pins the key and the limits.
 */
export const PRODUCT_SEO_KEY = "seo"

/** The longest each text may be: a page's SEO limits. */
export const PRODUCT_SEO_LIMITS = { title: 70, description: 320 } as const

/** A product's SEO texts. A text left out means the product's own is used. */
export type ProductSeo = { title?: string; description?: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const textOf = (value: unknown): string | undefined => {
  const text = typeof value === "string" ? value.trim() : ""
  return text || undefined
}

const seoOf = (title: unknown, description: unknown): ProductSeo => {
  const seo: ProductSeo = {}
  const titleText = textOf(title)
  const descriptionText = textOf(description)
  if (titleText) {
    seo.title = titleText
  }
  if (descriptionText) {
    seo.description = descriptionText
  }
  return seo
}

/** The SEO texts a product's metadata holds: trimmed text, nothing else. */
export const productSeoOf = (metadata: unknown): ProductSeo => {
  const seo = isRecord(metadata) ? metadata[PRODUCT_SEO_KEY] : undefined
  return isRecord(seo) ? seoOf(seo.title, seo.description) : {}
}

/**
 * The metadata a product update sends to store these texts: blanks left
 * out, and the key removed (an empty value removes a metadata key) when
 * nothing is left, so the product's own texts are used again.
 */
export const productSeoMetadata = (
  seo: ProductSeo
): Record<string, ProductSeo | ""> => {
  const kept = seoOf(seo.title, seo.description)
  return { [PRODUCT_SEO_KEY]: Object.keys(kept).length > 0 ? kept : "" }
}

/** Named entities a shop's editor writes, beyond the accented letters `namedEntity` builds. */
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  iexcl: "¡",
  iquest: "¿",
  ordf: "ª",
  ordm: "º",
  deg: "°",
  middot: "·",
  bull: "•",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  szlig: "ß",
}

const MARKS: Record<string, string> = {
  acute: "\u0301",
  grave: "\u0300",
  circ: "\u0302",
  uml: "\u0308",
  tilde: "\u0303",
  cedil: "\u0327",
  ring: "\u030a",
}

/** What a named entity stands for (`&oacute;` is ó, `&Ntilde;` is Ñ), or undefined for one it doesn't know. */
const namedEntity = (name: string): string | undefined => {
  // Own keys only: `&constructor;` is no entity.
  const key = [name, name.toLowerCase()].find((candidate) =>
    Object.prototype.hasOwnProperty.call(ENTITIES, candidate)
  )
  if (key) {
    return ENTITIES[key]
  }
  const accented = /^([a-zA-Z])(acute|grave|circ|uml|tilde|cedil|ring)$/.exec(
    name
  )
  const letter = accented
    ? (accented[1] + MARKS[accented[2]]).normalize("NFC")
    : ""
  return letter.length === 1 ? letter : undefined
}

// Tags that end a block of text part the words around them; inline ones (b, em, a) don't.
const BLOCK_TAG =
  /<\/?(?:p|div|br|hr|li|ul|ol|h[1-6]|tr|td|th|table|thead|tbody|section|article|header|footer|blockquote|pre|figure|figcaption|dl|dt|dd)\b[^>]*>/gi

/** HTML as the text a search result shows: no scripts, styles, tags or entities, whitespace collapsed. */
const plainText = (html: string): string =>
  html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(BLOCK_TAG, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (entity, name: string) => {
      if (name[0] !== "#") {
        return namedEntity(name) ?? entity
      }
      const code =
        name[1] === "x" || name[1] === "X"
          ? parseInt(name.slice(2), 16)
          : parseInt(name.slice(1), 10)
      // Only a Unicode scalar value: fromCodePoint throws past U+10FFFF.
      return Number.isFinite(code) &&
        code <= 0x10ffff &&
        !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : entity
    })
    // A control character, written raw or as an entity, is no text a result shows.
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()

/** What `productSearchTexts` reads from a product. */
export type ProductSearchSource = {
  title: string
  subtitle?: string | null
  description?: string | null
  metadata?: unknown
}

/**
 * What a search engine is given for a product: its SEO title, else its
 * name; its SEO description, else its subtitle, else its description, as
 * plain text. The description is empty when the product says nothing.
 * Cutting it to what a result shows is the caller's job.
 */
export const productSearchTexts = (
  product: ProductSearchSource
): { title: string; description: string } => {
  const seo = productSeoOf(product.metadata)
  return {
    title: seo.title ?? product.title.trim(),
    description:
      seo.description ??
      (plainText(product.subtitle ?? "") ||
        plainText(product.description ?? "")),
  }
}
