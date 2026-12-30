import { HttpTypes } from "@medusajs/types"
import { createColumnHelper } from "@tanstack/react-table"
import { TFunction } from "i18next"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { StatusBadge, TagBadge } from "../../../../../components/common/status-badge"
import { Thumbnail } from "../../../../../components/common/thumbnail"
import { selectColumn } from "../../../../../components/table/selection-bar"
import { PlaceholderCell } from "../../../../../components/table/table-cells/common/placeholder-cell"
import { packPriceRange, readPack } from "../../../../../lib/packs"
import { productCollections } from "../../../../../lib/product-collections"
import { seededName } from "../../../../../lib/seeded-names"
import {
  FactVariant,
  StoreCurrencies,
  priceRange,
  readAmount,
  readCurrency,
  variantPrice,
} from "../../../product-detail/product-facts"
import { ProductActions } from "./product-list-table-actions"

const columnHelper = createColumnHelper<HttpTypes.AdminProduct>()

const STATUS_TONE = {
  draft: "grey",
  proposed: "amber",
  published: "green",
  rejected: "red",
} as const

/**
 * "$1,400 - $1,600", or one price when every variant costs the same. In the
 * product's own currency when it has no price in the store's: "USD 60".
 */
export const productPriceLabel = (
  product: Pick<HttpTypes.AdminProduct, "variants"> & {
    metadata?: Record<string, unknown> | null
  },
  soldIn: StoreCurrencies | undefined
): string | null => {
  const variants = (product.variants ?? []) as FactVariant[]
  const read = readCurrency(variants, soldIn)
  if (!read.currency) return null
  const range =
    packPriceRange(product, read.currency) ??
    priceRange(variants.map((v) => variantPrice(v, read.currency)))
  if (!range) return null
  const format = (amount: number) => readAmount(amount, read)
  return range.min === range.max
    ? format(range.min)
    : `${format(range.min)} - ${format(range.max)}`
}

/** "12 packs", or that there are none. */
const packStock = (t: TFunction, available: number | null) =>
  available === 0
    ? t("products.pack.soldOut")
    : available === null
    ? t("products.pack.always")
    : t("products.pack.count", { count: available })

/**
 * Pagly: the Companion App product list. Photo, name and "Tipo · variantes",
 * then price, collection, channel and state. `selectable` adds the
 * checkboxes of the plugin's bulk actions.
 */
export const useProductListColumns = (
  soldIn: StoreCurrencies | undefined,
  {
    selectable = false,
    onDeleted,
  }: { selectable?: boolean; onDeleted?: (id: string) => void } = {}
) => {
  const { t } = useTranslation()

  return useMemo(
    () => [
      ...(selectable
        ? [selectColumn<HttpTypes.AdminProduct>(t, (product) => product.title)]
        : []),
      columnHelper.display({
        id: "product",
        header: () => t("fields.product"),
        cell: ({ row }) => {
          const product = row.original
          const count = product.variants?.length ?? 0
          const pack = readPack(product)
          const hasOptions = (product.options ?? []).some(
            (option) => option.title !== "Default option"
          )
          return (
            <div className="flex items-center gap-x-3 py-2.5">
              <Thumbnail src={product.thumbnail} size="large" />
              <div className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-x-1.5">
                  <span className="txt-compact-small-plus text-ui-fg-base truncate">
                    {product.title}
                  </span>
                  {pack && <TagBadge>{t("products.pack.badge")}</TagBadge>}
                </span>
                <span className="txt-compact-small text-ui-fg-muted flex items-center gap-x-[5px] truncate">
                  {product.type?.value && (
                    <>
                      <span>{product.type.value}</span>
                      <span aria-hidden className="bg-ui-fg-muted size-0.5 rounded-full" />
                    </>
                  )}
                  <span>
                    {pack
                      ? packStock(t, pack.available)
                      : hasOptions
                      ? t("products.variantCount", { count })
                      : t("products.list.noVariants")}
                  </span>
                </span>
              </div>
            </div>
          )
        },
      }),
      columnHelper.display({
        id: "price",
        header: () => (
          <div className="w-full text-right">{t("fields.price")}</div>
        ),
        cell: ({ row }) => {
          const label = productPriceLabel(row.original, soldIn)
          return label ? (
            <div className="txt-compact-small-plus w-full whitespace-nowrap text-right tabular-nums">
              {label}
            </div>
          ) : (
            <PlaceholderCell />
          )
        },
      }),
      columnHelper.display({
        id: "collection",
        header: () => t("fields.collection"),
        cell: ({ row }) => {
          const titles = productCollections(row.original)
            .map((c) => c?.title)
            .filter(Boolean)
          return titles.length ? (
            <span className="txt-compact-small-plus truncate">
              {titles.join(", ")}
            </span>
          ) : (
            <PlaceholderCell />
          )
        },
      }),
      columnHelper.display({
        id: "sales_channels",
        header: () => t("fields.salesChannels"),
        cell: ({ row }) => {
          const channels = (row.original.sales_channels ?? []).filter(Boolean)
          if (!channels.length) return <PlaceholderCell />
          return (
            <div className="flex flex-wrap gap-1">
              {channels.slice(0, 2).map((sc) => (
                <TagBadge key={sc!.id}>{seededName(t, sc!.name)}</TagBadge>
              ))}
              {channels.length > 2 && (
                <TagBadge>
                  {t("general.plusCountMore", { count: channels.length - 2 })}
                </TagBadge>
              )}
            </div>
          )
        },
      }),
      columnHelper.display({
        id: "status",
        header: () => t("fields.status"),
        cell: ({ row }) => {
          const status = row.original.status
          if (!status) return <PlaceholderCell />
          return (
            <StatusBadge tone={STATUS_TONE[status]}>
              {t(`products.productStatus.${status}`)}
            </StatusBadge>
          )
        },
      }),
      columnHelper.display({
        id: "actions",
        cell: ({ row }) => (
          <ProductActions
            product={row.original}
            onDeleted={() => onDeleted?.(row.original.id)}
          />
        ),
      }),
    ],
    [t, soldIn, selectable, onDeleted]
  )
}
