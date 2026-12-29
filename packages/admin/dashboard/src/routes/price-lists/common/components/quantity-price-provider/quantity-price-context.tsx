import { createContext } from "react"
import { CellNotes } from "../../../../../components/table/table-cells/common/tiered-price-cell/cell-notes"
import { QuantityPriceInfo } from "../../types"

type QuantityPriceContextType = {
  onOpenQuantityPricesModal: (info: QuantityPriceInfo) => void
  onCloseQuantityPricesModal: () => void
  /** Pagly: what the cells say of their prices beside the normal ones. */
  cellNotes: CellNotes
}

export const QuantityPriceContext =
  createContext<QuantityPriceContextType | null>(null)
