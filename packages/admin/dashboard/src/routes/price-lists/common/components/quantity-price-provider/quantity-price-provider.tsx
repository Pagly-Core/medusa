import { ContextType, PropsWithChildren } from "react"
import { QuantityPriceContext } from "./quantity-price-context"

type QuantityPriceProviderProps = PropsWithChildren<
  NonNullable<ContextType<typeof QuantityPriceContext>>
>

export const QuantityPriceProvider = ({
  children,
  onOpenQuantityPricesModal,
  onCloseQuantityPricesModal,
  cellNotes,
}: QuantityPriceProviderProps) => {
  return (
    <QuantityPriceContext.Provider
      value={{
        onOpenQuantityPricesModal,
        onCloseQuantityPricesModal,
        cellNotes,
      }}
    >
      {children}
    </QuantityPriceContext.Provider>
  )
}
