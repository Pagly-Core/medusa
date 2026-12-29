import { HttpTypes } from "@medusajs/types"
import { ReactNode, useCallback, useState } from "react"
import { UseFormReturn } from "react-hook-form"
import {
  StackedFocusModal,
  useStackedModal,
} from "../../../../../components/modals"
import {
  getCurrencyDecimalDigits,
  getCurrencySymbol,
} from "../../../../../lib/data/currencies"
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
    pricePreferences,
  })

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

  const getCellNote = useCallback(
    (field: string, amount: unknown, tiers: unknown) => {
      const cell = cellOf(field)
      return cell ? cellNoteOf(amount, tiers, cell) : undefined
    },
    [cellOf, cellNoteOf]
  )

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
    ? `products.${editingCell.productId}.variants.${editingCell.variantId}.${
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
      getCellNote={getCellNote}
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
            regions={regions}
            pricePreferences={pricePreferences}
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
              noteOf(amount, { ...editingCell, quantity })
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
