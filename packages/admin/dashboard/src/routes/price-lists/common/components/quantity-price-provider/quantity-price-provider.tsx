import { ContextType, PropsWithChildren } from "react"
import { QuantityPriceContext } from "./quantity-price-context"

type QuantityPriceProviderProps = PropsWithChildren<
  NonNullable<ContextType<typeof QuantityPriceContext>>
>

export const QuantityPriceProvider = ({
  children,
  onOpenQuantityPricesModal,
  onCloseQuantityPricesModal,
  getCellNote,
}: QuantityPriceProviderProps) => {
  return (
    <QuantityPriceContext.Provider
      value={{
        onOpenQuantityPricesModal,
        onCloseQuantityPricesModal,
        getCellNote,
      }}
    >
      {children}
    </QuantityPriceContext.Provider>
  )
}
