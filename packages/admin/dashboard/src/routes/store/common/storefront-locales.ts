/**
 * Pagly: the languages a store may add (F-327). The storefront has message
 * catalogues for Spanish, English and Portuguese alone, and offers shoppers
 * only those (Pagly-Core/pagly-storefront-theme-b2c-1#504): a store language
 * without one would show the interface in another. These are the backend's
 * locales in those languages (the translation module's defaults); the spec
 * fails when the backend gains one that is not listed here.
 */
export const STOREFRONT_LOCALE_CODES = [
  "en-US",
  "en-GB",
  "en-AU",
  "en-CA",
  "es-ES",
  "es-MX",
  "es-AR",
  "pt-BR",
  "pt-PT",
]

/**
 * The picker's list query, asking the backend for those languages only, so
 * its count, pages and search stay right.
 */
export const withStorefrontLocales = <T extends object>(params: T) => ({
  ...params,
  code: STOREFRONT_LOCALE_CODES,
})
