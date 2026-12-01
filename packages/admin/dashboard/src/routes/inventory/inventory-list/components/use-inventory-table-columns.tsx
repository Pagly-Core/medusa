import { AdminInventoryItem } from "@medusajs/types"

import { Checkbox } from "@medusajs/ui"
import { createColumnHelper } from "@tanstack/react-table"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "../../../../components/common/status-badge"
import { Thumbnail } from "../../../../components/common/thumbnail"
import { PlaceholderCell } from "../../../../components/table/table-cells/common/placeholder-cell"
import { isColourOption, swatchHex } from "../../../../lib/colour-swatches"
import { formatQuantity } from "../../../../lib/format-quantity"
import { InventoryActions } from "./inventory-actions"
import { LOW_STOCK } from "./inventory-stats"

const columnHelper = createColumnHelper<AdminInventoryItem>()

type ItemVariant = {
  title?: string | null
  thumbnail?: string | null
  product?: { title?: string | null; thumbnail?: string | null } | null
  options?: { value?: string | null; option?: { title?: string | null } | null }[] | null
}

/** The variant an item stocks, when it stocks exactly one. */
export const itemVariant = (item: AdminInventoryItem): ItemVariant | null => {
  const variants = (item as { variants?: ItemVariant[] }).variants ?? []
  return variants.length === 1 ? variants[0] : null
}

/** "Negro · XS": the variant's real option values; none for a product's one version. */
export const itemOptions = (variant: ItemVariant | null) =>
  (variant?.options ?? []).filter(
    (o) => o.value && o.option?.title !== "Default option"
  )

/** The fields the list reads: the item, and the variant and product it stocks. */
export const INVENTORY_LIST_FIELDS =
  "id,title,sku,unit_of_measure,stocked_quantity,reserved_quantity,*location_levels,variants.title,variants.thumbnail,variants.product.title,variants.product.thumbnail,variants.options.value,variants.options.option.title"

export const useInventoryTableColumns = () => {
  const { t } = useTranslation()

  return useMemo(
    () => [
      columnHelper.display({
        id: "select",
        header: ({ table }) => {
          return (
            <Checkbox
              checked={
                table.getIsSomePageRowsSelected()
                  ? "indeterminate"
                  : table.getIsAllPageRowsSelected()
              }
              onCheckedChange={(value) =>
                table.toggleAllPageRowsSelected(!!value)
              }
            />
          )
        },
        cell: ({ row }) => {
          return (
            <Checkbox
              checked={row.getIsSelected()}
              onCheckedChange={(value) => row.toggleSelected(!!value)}
              onClick={(e) => {
                e.stopPropagation()
              }}
            />
          )
        },
      }),
      columnHelper.display({
        id: "product",
        header: t("fields.product"),
        cell: ({ row }) => {
          const item = row.original
          const variant = itemVariant(item)
          const options = itemOptions(variant)
          const colour = options.find((o) => isColourOption(o.option?.title))
          const hex = colour?.value ? swatchHex(colour.value) : null
          const title = variant?.product?.title ?? item.title

          if (!title) {
            return <PlaceholderCell />
          }

          return (
            <div className="flex items-center gap-x-3 overflow-hidden py-2.5">
              <Thumbnail
                size="large"
                src={variant?.thumbnail ?? variant?.product?.thumbnail}
              />
              <div className="flex min-w-0 flex-col">
                <span className="txt-compact-small-plus text-ui-fg-base truncate">
                  {title}
                </span>
                {options.length > 0 && (
                  <span className="txt-compact-small text-ui-fg-subtle flex items-center gap-x-1.5 truncate">
                    {hex && (
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-[2px] border border-black/10"
                        style={{ background: hex }}
                      />
                    )}
                    {options.map((o) => o.value).join(" · ")}
                  </span>
                )}
              </div>
            </div>
          )
        },
      }),
      columnHelper.accessor("sku", {
        header: t("fields.sku"),
        cell: ({ getValue }) => {
          const sku = getValue() as string

          if (!sku) {
            return <PlaceholderCell />
          }

          return (
            <div className="flex size-full items-center overflow-hidden">
              <span className="truncate font-mono">{sku}</span>
            </div>
          )
        },
      }),
      columnHelper.accessor("reserved_quantity", {
        header: t("inventory.reserved"),
        cell: ({ getValue, row }) => {
          const quantity = getValue()

          if (Number.isNaN(quantity)) {
            return <PlaceholderCell />
          }

          return (
            <span className="tabular-nums">
              {formatQuantity(quantity, row.original.unit_of_measure)}
            </span>
          )
        },
      }),
      columnHelper.accessor("stocked_quantity", {
        header: () => <div className="w-full text-right">{t("inventory.list.stock")}</div>,
        cell: ({ getValue, row }) => {
          const quantity = getValue()

          if (Number.isNaN(quantity)) {
            return <PlaceholderCell />
          }

          return (
            <div className="flex w-full items-center justify-end gap-x-2.5">
              {quantity <= 0 ? (
                <StatusBadge tone="red">{t("inventory.list.out")}</StatusBadge>
              ) : quantity <= LOW_STOCK ? (
                <StatusBadge tone="amber">{t("inventory.list.low")}</StatusBadge>
              ) : null}
              <span className="txt-compact-small-plus tabular-nums">
                {formatQuantity(quantity, row.original.unit_of_measure)}
              </span>
            </div>
          )
        },
      }),
      columnHelper.display({
        id: "actions",
        cell: ({ row }) => <InventoryActions item={row.original} />,
      }),
    ],
    [t]
  )
}
