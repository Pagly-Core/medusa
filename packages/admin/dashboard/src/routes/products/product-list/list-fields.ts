import { productCollectionFields } from "../../../lib/product-collections"

/** The list's own fields: what the photo, price and type columns read. */
export const listFields = () =>
  `id,title,handle,status,thumbnail,metadata,${productCollectionFields()},*sales_channels,type.value,options.title,variants.id,variants.prices.amount,variants.prices.currency_code,variants.prices.rules,variants.prices.price_rules.attribute,variants.prices.price_rules.value,-tags,-images`

/** The list's first page as the table asks for it, so the loader's prefetch is the table's. */
export const firstPageQuery = () => ({
  limit: 20,
  offset: 0,
  fields: listFields(),
  is_giftcard: false,
})
