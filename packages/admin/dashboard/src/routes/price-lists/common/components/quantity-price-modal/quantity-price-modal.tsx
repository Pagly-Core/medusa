import { HttpTypes } from "@medusajs/types"
import { ReactNode, useCallback, useMemo, useState } from "react"
import { UseFormReturn } from "react-hook-form"
import {
  StackedFocusModal,
  useStackedModal,
} from "../../../../../components/modals"
import {
  CellNotes,
  createSelectedCell,
} from "../../../../../components/table/table-cells/common/tiered-price-cell/cell-notes"
import {
  getCurrencyDecimalDigits,
  getCurrencySymbol,
} from "../../../../../lib/data/currencies"
import { ListedPrices } from "../../above-normal"
import { useAboveNormal } from "../../hooks/use-above-normal"
import { PriceListUpdateCurrencyPrice } from "../../schemas"
import { AboveNormalTotal } from "../above-normal-total/above-normal-total"
import { QuantityPriceForm } from "../quantity-price-form/quantity-price-form"
import { QuantityPriceProvider } from "../quantity-price-provider/quantity-price-provider"

const QUANTITY_PRICE_MODAL_ID = "quantity-price-modal"

type EditingCell = {
  productId: string
  variantId: string
  currencyCode: string
  regionId?: string
}

const variantPathOf = ({ productId, variantId }: EditingCell) =>
  `products.${productId}.variants.${variantId}`

/** A price's field in its parts: `products.x.variants.y`, `currency_prices` and `uyu`. */
const pathOf = (field: string) => {
  const parts = field.split(".")
  return [parts.slice(0, 4).join("."), parts[4], parts[5]]
}

type QuantityPriceModalProps = {
  form: UseFormReturn<any>
  /** The list's type: what is said of a price above the normal one goes by it. */
  type: string | undefined
  products?: HttpTypes.AdminProduct[]
  regions: HttpTypes.AdminRegion[]
  pricePreferences: HttpTypes.AdminPricePreference[]
  children: (api: { isModalOpen: boolean }) => ReactNode
}

/**
 * Wraps the price grid with everything required to edit quantity-based
 * (tiered) prices for a cell: the provider the grid cells resolve, the stacked
 * modal, and the quantity price form.
 *
 * Pagly: and with what says which prices are higher than the normal one.
 */
export const QuantityPriceModal = ({
  form,
  type,
  products,
  regions,
  pricePreferences,
  children,
}: QuantityPriceModalProps) => {
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null)
  const { getIsOpen, setIsOpen } = useStackedModal()

  const isModalOpen = getIsOpen(QUANTITY_PRICE_MODAL_ID)

  const { normalPrices, isSale, noteOf, cellNoteOf } = useAboveNormal({
    type,
    products,
    regions,
    pricePreferences,
  })
  const [selected] = useState(createSelectedCell)

  const cellOf = useCallback(
    (field: string): EditingCell | null => {
      const parts = field.split(".")

      if (parts.length < 6) {
        return null
      }

      const isRegion = parts[4] === "region_prices"
      const code = parts[5]

      return {
        productId: parts[1],
        variantId: parts[3],
        currencyCode: isRegion
          ? regions.find((r) => r.id === code)?.currency_code ?? code
          : code,
        regionId: isRegion ? code : undefined,
      }
    },
    [regions]
  )

  const cellNotes = useMemo<CellNotes>(
    () => ({
      // A currency's price goes by which regions the list prices on their own.
      fieldsOf: (field) => {
        const [variant, prices, code] = pathOf(field)
        return [
          field,
          `${variant}.conditional_${prices}.${code}`,
          `${variant}.region_prices`,
          `${variant}.conditional_region_prices`,
        ]
      },
      noteOf: (
        field,
        [amount, tiers, region_prices, conditional_region_prices]
      ) => {
        const cell = cellOf(field)
        return cell
          ? cellNoteOf(amount, tiers, cell, {
              region_prices,
              conditional_region_prices,
            } as ListedPrices)
          : undefined
      },
      selected,
    }),
    [cellOf, cellNoteOf, selected]
  )

  const nameOf = (field: string) => {
    const variantId = cellOf(field)?.variantId
    return (
      products
        ?.flatMap((product) => product.variants ?? [])
        .find((variant) => variant.id === variantId)?.title ?? undefined
    )
  }

  const handleOpen = ({ field }: { field: string }) => {
    const cell = cellOf(field)

    if (!cell) {
      return
    }

    setEditingCell(cell)
    setIsOpen(QUANTITY_PRICE_MODAL_ID, true)
  }

  const handleClose = () => {
    setIsOpen(QUANTITY_PRICE_MODAL_ID, false)
    setEditingCell(null)
  }

  const editingProduct = editingCell
    ? products?.find((p) =>
        p.variants?.some((v) => v.id === editingCell.variantId)
      )
    : undefined

  const editingVariant = editingProduct?.variants?.find(
    (v) => v.id === editingCell?.variantId
  )

  const conditionalPath = editingCell
    ? `${variantPathOf(editingCell)}.${
        editingCell.regionId
          ? "conditional_region_prices"
          : "conditional_currency_prices"
      }.${editingCell.regionId ?? editingCell.currencyCode}`
    : null

  const columnLabel = editingCell
    ? editingCell.regionId
      ? regions.find((r) => r.id === editingCell.regionId)?.name ??
        editingCell.regionId
      : editingCell.currencyCode.toUpperCase()
    : ""

  const entityLabel =
    [editingProduct?.title, editingVariant?.title]
      .filter(Boolean)
      .join(" - ") || "Product"

  const name = editingCell ? `${entityLabel} (${columnLabel})` : "Product"

  return (
    <QuantityPriceProvider
      onOpenQuantityPricesModal={handleOpen}
      onCloseQuantityPricesModal={handleClose}
      cellNotes={cellNotes}
    >
      <StackedFocusModal
        id={QUANTITY_PRICE_MODAL_ID}
        onOpenChangeCallback={(open) => {
          if (!open) {
            setEditingCell(null)
          }
        }}
      >
        <div className="flex size-full flex-col overflow-hidden">
          <div className="min-h-0 flex-1">{children({ isModalOpen })}</div>
          <AboveNormalTotal
            control={form.control}
            normalPrices={normalPrices}
            isSale={isSale}
            notes={cellNotes}
            nameOf={nameOf}
          />
        </div>

        {editingCell && conditionalPath && (
          <QuantityPriceForm
            info={{
              currency: {
                code: editingCell.currencyCode,
                name,
                symbol_native: getCurrencySymbol(editingCell.currencyCode),
                decimal_digits: getCurrencyDecimalDigits(
                  editingCell.currencyCode
                ),
              },
              name,
              prices:
                (form.getValues(
                  conditionalPath
                ) as PriceListUpdateCurrencyPrice[]) || [],
            }}
            noteOf={(amount, quantity) =>
              noteOf(
                amount,
                { ...editingCell, quantity },
                form.getValues(variantPathOf(editingCell))
              )
            }
            onClose={handleClose}
            onSave={(prices) => {
              form.setValue(conditionalPath, prices, { shouldDirty: true })
              handleClose()
            }}
          />
        )}
      </StackedFocusModal>
    </QuantityPriceProvider>
  )
}
