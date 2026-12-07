import { ArrowUpRightOnBox, PencilSquare, Photo } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Button, Heading, Text, clx } from "@medusajs/ui"
import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ActionMenu } from "../../../../components/common/action-menu"
import { StatusBadge } from "../../../../components/common/status-badge"
import { useProductVariants } from "../../../../hooks/api/products"
import { formatQuantity } from "../../../../lib/format-quantity"
import { useStorefrontHref } from "../../../../lib/storefront"
import { isColourOption } from "../../../../lib/colour-swatches"
import { LOW_STOCK } from "../../../../lib/stock-levels"

type Item = HttpTypes.AdminInventoryItemResponse["inventory_item"]

export type ItemVariant = {
  id: string
  title?: string | null
  product_id?: string | null
  product?: {
    id: string
    title?: string | null
    handle?: string | null
    status?: string | null
    thumbnail?: string | null
  } | null
  thumbnail?: string | null
  options?: {
    option_id?: string | null
    value?: string | null
    option?: { title?: string | null } | null
  }[] | null
}

const DEFAULT_OPTION = "Default option"

/** The one variant this item stocks, if it stocks exactly one. */
export const itemVariant = (item: Item): ItemVariant | null => {
  const variants = ((item as { variants?: ItemVariant[] }).variants ?? [])
  return variants.length === 1 ? variants[0] : null
}

/** "Negro / XS": the variant's real option values, in the product's order. */
export const variantValues = (variant: ItemVariant | null) =>
  (variant?.options ?? [])
    .filter((o) => o.value && o.option?.title !== DEFAULT_OPTION)
    .map((o) => o.value as string)

/**
 * Pagly: the inventory item's header, as the Companion App draws it: the
 * product's photo and name with the variant, its SKU and units with how they
 * stand, the store link and a menu to edit.
 */
export const InventoryItemHeader = ({ item }: { item: Item }) => {
  const { t } = useTranslation()
  const variant = itemVariant(item)
  const values = variantValues(variant)
  const title = variant?.product?.title ?? item.title ?? item.sku ?? ""
  const stocked = item.stocked_quantity ?? 0
  const storeHref = useStorefrontHref()(
    variant?.product?.handle
      ? `/products/${encodeURIComponent(variant.product.handle)}`
      : ""
  )
  const thumbnail = variant?.thumbnail ?? variant?.product?.thumbnail

  const line = [
    item.sku ? <span className="font-mono">{item.sku}</span> : null,
    t("inventory.item.units", {
      count: stocked,
      units: formatQuantity(stocked, item.unit_of_measure),
    }),
  ].filter(Boolean)

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex size-[50px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#e4e4e4] bg-[#fef9f6]">
        {thumbnail ? (
          <img src={thumbnail} alt="" className="size-full object-contain" />
        ) : (
          <Photo className="text-ui-fg-muted" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-y-0.5">
        <Heading className="flex flex-wrap items-center gap-x-2 text-[18px] leading-[25px]">
          <span>{title}</span>
          {values.length > 0 && (
            <>
              <span aria-hidden className="bg-ui-fg-muted size-0.5 rounded-full" />
              <span className="text-ui-fg-subtle font-normal">
                {values.join(" / ")}
              </span>
            </>
          )}
        </Heading>
        <Text
          size="small"
          className="text-ui-fg-subtle flex flex-wrap items-center gap-x-1.5 tabular-nums"
          asChild
        >
          <div>
            {line.map((fact, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <span aria-hidden className="bg-ui-fg-muted size-0.5 rounded-full" />
                )}
                <span>{fact}</span>
              </Fragment>
            ))}
            <StockBadge stocked={stocked} />
          </div>
        </Text>
      </div>
      <div className="flex items-center gap-x-5">
        {storeHref && variant?.product?.status === "published" && (
          <Button size="small" variant="secondary" asChild>
            <a href={storeHref} target="_blank" rel="noopener noreferrer">
              <ArrowUpRightOnBox />
              {t("onlineStore.view")}
            </a>
          </Button>
        )}
        <ActionMenu
          groups={[
            {
              actions: [
                {
                  icon: <PencilSquare />,
                  label: t("actions.edit"),
                  to: "edit",
                },
              ],
            },
          ]}
        />
      </div>
    </div>
  )
}

export const StockBadge = ({ stocked }: { stocked: number }) => {
  const { t } = useTranslation()
  return stocked <= 0 ? (
    <StatusBadge tone="red">{t("inventory.list.out")}</StatusBadge>
  ) : stocked <= LOW_STOCK ? (
    <StatusBadge tone="amber">{t("inventory.list.low")}</StatusBadge>
  ) : (
    <StatusBadge tone="blue">{t("products.page.variants.stocked")}</StatusBadge>
  )
}

type SiblingVariant = {
  id: string
  options?: { option_id?: string | null; value?: string | null }[] | null
  inventory_items?: {
    inventory_item_id?: string | null
    inventory?: { location_levels?: { stocked_quantity?: number | null }[] | null } | null
  }[] | null
}

/**
 * The item's siblings: the product's other variants that differ only in the
 * last option (the sizes of one colour), each with its units, to jump
 * between their items. Nothing for a variant with one option value or none.
 */
export const siblingsOf = (
  variant: ItemVariant | null,
  variants: SiblingVariant[]
) => {
  const own = (variant?.options ?? []).filter((o) => o.option?.title !== DEFAULT_OPTION)
  if (!variant || !own.length) return []
  // The colour stays and the other option varies (the sizes of one colour);
  // without a colour, the last option the variant lists varies.
  const colourAt = own.findIndex((o) => isColourOption(o.option?.title))
  const varying =
    colourAt >= 0 && own.length > 1
      ? own.find((_, i) => i !== colourAt)!
      : own[own.length - 1]
  const last = varying.option_id
  const fixed = own.filter((o) => o !== varying)
  return variants
    .filter((v) =>
      fixed.every((f) =>
        v.options?.some((o) => o.option_id === f.option_id && o.value === f.value)
      )
    )
    .map((v) => {
      const item = v.inventory_items?.[0]
      return {
        id: v.id,
        itemId: item?.inventory_item_id ?? null,
        label: v.options?.find((o) => o.option_id === last)?.value ?? "",
        units: (item?.inventory?.location_levels ?? []).reduce(
          (sum, l) => sum + (l.stocked_quantity ?? 0),
          0
        ),
        current: v.id === variant.id,
      }
    })
    .filter((s) => s.label && s.itemId)
}

export const InventoryItemSiblings = ({ item }: { item: Item }) => {
  const variant = itemVariant(item)
  const productId = variant?.product?.id ?? variant?.product_id ?? ""
  const { variants } = useProductVariants(
    productId,
    {
      limit: 100,
      order: "variant_rank",
      fields:
        "id,options.option_id,options.value,inventory_items.inventory_item_id,*inventory_items.inventory.location_levels",
    },
    { enabled: !!productId }
  )
  const siblings = siblingsOf(variant, (variants ?? []) as SiblingVariant[])

  if (siblings.length < 2) return null

  return (
    <nav
      aria-label={variantValues(variant).slice(0, -1).join(" / ") || undefined}
      className="flex w-fit flex-wrap items-center gap-[3px] rounded-lg bg-[#f4f4f4] p-[3px]"
    >
      {siblings.map((s) => (
        <Link
          key={s.id}
          to={`/inventory/${s.itemId}`}
          aria-current={s.current ? "page" : undefined}
          className={clx(
            "txt-compact-small-plus flex h-[30px] items-center gap-x-[5px] rounded-md px-2.5",
            s.current
              ? "bg-ui-bg-base text-ui-fg-base"
              : "text-ui-fg-subtle hover:text-ui-fg-base"
          )}
        >
          {s.label}
          <span className={clx("txt-compact-small tabular-nums", s.current ? "text-ui-fg-subtle" : "text-ui-fg-muted")}>
            {s.units}
          </span>
        </Link>
      ))}
    </nav>
  )
}
