import { useTranslation } from "react-i18next"
import { PaymentProviderDTO } from "@medusajs/types"

import { formatProvider } from "../../../../../lib/format-provider"
import { useShownPaymentProviders } from "../../../../../routes/regions/common/hooks/use-shown-payment-providers"
import { PlaceholderCell } from "../../common/placeholder-cell"
import { ListSummary } from "../../../../common/list-summary"

type PaymentProvidersCellProps = {
  paymentProviders?: PaymentProviderDTO[] | null
}

export const PaymentProvidersCell = ({
  paymentProviders,
}: PaymentProvidersCellProps) => {
  const shown = useShownPaymentProviders(paymentProviders)

  if (shown.length === 0) {
    return <PlaceholderCell />
  }

  const displayValues = shown.map((p) => formatProvider(p.id))

  return (
    <div className="flex size-full items-center overflow-hidden">
      <ListSummary list={displayValues} />
    </div>
  )
}

export const PaymentProvidersHeader = () => {
  const { t } = useTranslation()

  return (
    <div className="flex size-full items-center overflow-hidden">
      <span className="truncate">{t("fields.paymentProviders")}</span>
    </div>
  )
}
