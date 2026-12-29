import { useMemo, useSyncExternalStore } from "react"
import { Control, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import {
  CellNotes,
  useCellNote,
} from "../../../../../components/table/table-cells/common/tiered-price-cell/cell-notes"
import { countAboveNormal, NormalPrices } from "../../above-normal"

type AboveNormalTotalProps = {
  control: Control<any>
  normalPrices: NormalPrices
  isSale: boolean
  notes: CellNotes
  /** The variant a field's price is for, as the grid names it. */
  nameOf: (field: string) => string | undefined
}

/**
 * Pagly: under the grid, what is said of the price the merchant is on, and how
 * many are higher than the normal one. It alone follows every price, so the
 * grid isn't drawn again, and it keeps its height while they move.
 */
export const AboveNormalTotal = ({
  control,
  normalPrices,
  isSale,
  notes,
  nameOf,
}: AboveNormalTotalProps) => {
  const { t } = useTranslation()
  const products = useWatch({ control, name: "products" })
  const selected = useSyncExternalStore(
    notes.selected.subscribe,
    notes.selected.get
  )

  const total = useMemo(
    () => countAboveNormal(products, normalPrices),
    [products, normalPrices]
  )

  return (
    <div role="status" aria-atomic="false" className="shrink-0">
      {total > 0 && (
        <div className="txt-compact-xsmall md:txt-compact-small text-ui-tag-orange-text bg-ui-bg-base flex flex-col gap-x-4 border-t px-4 py-2 md:flex-row">
          <p className="flex min-h-5 min-w-0 flex-1 whitespace-pre">
            {selected && (
              <SelectedNote
                key={selected}
                field={selected}
                control={control}
                notes={notes}
                name={nameOf(selected)}
              />
            )}
          </p>
          <p className="shrink-0">
            {isSale
              ? t("priceLists.aboveNormal.sale.total", { total })
              : t("priceLists.aboveNormal.override.total", { total })}
          </p>
        </div>
      )}
    </div>
  )
}

const SelectedNote = ({
  field,
  control,
  notes,
  name,
}: {
  field: string
  control: Control<any>
  notes: CellNotes
  name?: string
}) => {
  const note = useCellNote(control, field, notes)

  if (!note) {
    return null
  }

  return (
    <>
      {name && (
        <>
          {/* A long name gives way, never the words. */}
          <span className="min-w-0 shrink-[9999] truncate">{name}</span>
          <span className="shrink-0">{" · "}</span>
        </>
      )}
      <span className="min-w-0 truncate">{note}</span>
    </>
  )
}
