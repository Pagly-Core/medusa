import { createContext } from "react"
import { QuantityPriceInfo } from "../../types"

type QuantityPriceContextType = {
  onOpenQuantityPricesModal: (info: QuantityPriceInfo) => void
  onCloseQuantityPricesModal: () => void
  /** Pagly: what a cell says of its price beside the normal one, if anything. */
  getCellNote: (
    field: string,
    amount: unknown,
    tiers: unknown
  ) => string | undefined
}

export const QuantityPriceContext =
  createContext<QuantityPriceContextType | null>(null)
