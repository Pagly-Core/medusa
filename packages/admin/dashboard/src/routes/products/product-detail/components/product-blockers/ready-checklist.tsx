import { Check } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Button, Heading, Text, clx, toast } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { useUpdateProduct } from "../../../../../hooks/api/products"
import { readPack } from "../../../../../lib/packs"
import { useMediaAlts } from "../../../../../lib/media-alt"
import {
  FactVariant,
  StockCover,
  isCovered,
  isOutOfStock,
  variantPrice,
} from "../../product-facts"
import { ProductPageFacts } from "../../use-product-page-facts"

export type ReadyItemId =
  | "photos"
  | "price"
  | "stock"
  | "description"
  | "measures"
  | "alt"
  | "channel"

/** `fix`: where it is finished when it isn't done; null when a card of the page does it. */
export type ReadyItem = { id: ReadyItemId; done: boolean; fix: string | null }

const hasText = (html?: string | null) =>
  !!html && html.replace(/<[^>]*>/g, "").trim().length > 0

/**
 * Pagly: what a draft has ready before it's published, in the Figma's order.
 * Alt text only counts when the media library can say (`alts` known).
 */
export const readyItems = ({
  product,
  variants,
  currency,
  alts,
  cover = null,
}: {
  product: Pick<
    HttpTypes.AdminProduct,
    | "images"
    | "thumbnail"
    | "description"
    | "weight"
    | "length"
    | "width"
    | "height"
    | "sales_channels"
    | "metadata"
  >
  variants: FactVariant[]
  currency: string
  alts: { enabled: boolean; urls: string[]; missing: number } | null
  /** What a part selling without stock (a preorder) covers. */
  cover?: StockCover
}): ReadyItem[] => {
  const photos = !!product.images?.length || !!product.thumbnail
  const priced =
    variants.length > 0 &&
    variants.every((v) => variantPrice(v, currency) !== null)
  // As the blockers read it: a variant sells when it isn't out of stock or
  // a part (a preorder) sells it without stock.
  const pack = readPack(product)
  const stocked = pack
    ? pack.available !== 0
    : variants.some((v) => !isOutOfStock(v) || isCovered(v, cover))
  const measured =
    !!product.weight && !!product.length && !!product.width && !!product.height

  const items: Omit<ReadyItem, "fix">[] = [
    { id: "photos", done: photos },
    { id: "price", done: priced },
    { id: "stock", done: stocked },
    { id: "description", done: hasText(product.description) },
  ]
  // A pack's products are what ships.
  if (!pack) {
    items.push({ id: "measures", done: measured })
  }
  if (alts?.enabled && photos) {
    items.push({ id: "alt", done: alts.missing === 0 })
  }
  // Only when it's missing: without a channel the store won't show it once
  // published. A product read without its channels is given the benefit.
  if (Array.isArray(product.sales_channels) && !product.sales_channels.length) {
    items.push({ id: "channel", done: false })
  }
  // What a pack costs and has comes from its products, in its own cards.
  return items.map((item) => ({
    ...item,
    fix:
      pack && (item.id === "price" || item.id === "stock")
        ? null
        : FIX[item.id],
  }))
}

/** Where an item that isn't done is finished. */
const FIX: Record<ReadyItemId, string> = {
  photos: "media?view=edit",
  price: "prices",
  stock: "stock",
  description: "edit",
  measures: "attributes",
  alt: "media?view=edit",
  channel: "sales-channels",
}

export const ReadyChecklist = ({
  product,
  facts,
}: {
  product: HttpTypes.AdminProduct
  facts: ProductPageFacts
}) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useUpdateProduct(product.id)
  const urls = [
    ...(product.images ?? []).map((i) => i.url),
    ...(product.thumbnail ? [product.thumbnail] : []),
  ]
  const { enabled, alts } = useMediaAlts(urls)
  const known = [...new Set(urls)].filter((u) => u in alts)
  const missing = known.filter((u) => !alts[u]?.trim()).length

  const items = readyItems({
    product,
    variants: facts.variants,
    currency: facts.currency,
    alts: { enabled, urls, missing },
    cover: facts.cover,
  })
  const done = items.filter((i) => i.done).length

  return (
    <div
      data-part="ready-checklist"
      className="dark:border-ui-border-base dark:bg-ui-bg-component flex flex-col gap-y-5 rounded-[10px] border border-[#e4e4e4] bg-[#f5f6fe] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Heading level="h2">
              {t("products.page.ready.title")}
              <span className="text-ui-fg-subtle font-normal">
                {" · "}
                {t("products.page.ready.count", {
                  done,
                  total: items.length,
                })}
              </span>
            </Heading>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={items.length}
              aria-valuenow={done}
              className="h-2 w-[225px] overflow-hidden rounded bg-[rgba(172,177,241,0.4)]"
            >
              <div
                className="h-full rounded bg-[#5371e9] transition-[width]"
                style={{ width: `${(done / items.length) * 100}%` }}
              />
            </div>
          </div>
          <Text size="small" className="text-ui-fg-subtle max-w-[480px]">
            {t("products.page.ready.detail")}
          </Text>
        </div>
        <Button
          size="small"
          isLoading={isPending}
          onClick={() =>
            mutateAsync(
              { status: "published" },
              { onError: (e) => toast.error(e.message) }
            )
          }
        >
          {t("products.page.ready.publish")}
        </Button>
      </div>
      <ul className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-3">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-x-2">
            <span
              aria-hidden
              className={clx(
                "flex size-5 shrink-0 items-center justify-center rounded-full",
                item.done
                  ? "bg-[#5371e9] text-white"
                  : "border border-dashed border-[rgba(48,48,48,0.4)]"
              )}
            >
              {item.done && <Check className="size-3.5" />}
            </span>
            <span className="txt-small text-ui-fg-base">
              {t(`products.page.ready.items.${item.id}`)}
            </span>
            {!item.done && item.fix && (
              <Link
                to={item.fix}
                className="txt-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover"
              >
                {t(
                  item.id === "alt"
                    ? "products.page.ready.write"
                    : "products.page.ready.add"
                )}
              </Link>
            )}
            <span className="sr-only">
              {item.done
                ? t("products.page.ready.doneLabel")
                : t("products.page.ready.missingLabel")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
