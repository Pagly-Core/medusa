import { useTranslation } from "react-i18next"

import { FulfillmentStatus } from "@medusajs/types"

import { getOrderFulfillmentStatus } from "../../../../../lib/order-helpers"
import { StatusCell } from "../../common/status-cell"

type FulfillmentStatusCellProps = {
  status: FulfillmentStatus
  /** Pagly: the order's own, which goes first once it is canceled. */
  orderStatus?: string
}

export const FulfillmentStatusCell = ({
  status,
  orderStatus,
}: FulfillmentStatusCellProps) => {
  const { t } = useTranslation()

  if (!status) {
    // TODO: remove this once fulfillment<>order link is added
    return "-"
  }

  const { label, color } = getOrderFulfillmentStatus(t, status, orderStatus)

  return <StatusCell color={color}>{label}</StatusCell>
}

export const FulfillmentStatusHeader = () => {
  const { t } = useTranslation()

  return (
    <div className="flex h-full w-full items-center">
      <span className="truncate">{t("fields.fulfillment")}</span>
    </div>
  )
}
