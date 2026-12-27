import { useTranslation } from "react-i18next"

import { OrderActionButton } from "./order-action-button"
import { OrderActions } from "./use-order-actions"

/**
 * Pagly: "Devolver o cambiar". Before anything was sent there is nothing to
 * come back, so it offers what gives the money back then: the refund and
 * canceling the order, each only while it can be done.
 */
export const ReturnButton = ({
  actions: { giveBack, refund, cancel, isUnsent },
  className,
}: {
  actions: OrderActions
  className?: string
}) => {
  const { t } = useTranslation()

  if (!giveBack) {
    return null
  }

  const canRefund = isUnsent && !!refund && !refund.off
  const canCancel = isUnsent && !!cancel && !cancel.off

  return (
    <OrderActionButton
      action={giveBack}
      className={className}
      note={
        canRefund && canCancel
          ? t("orders.actions.instead.refundOrCancel")
          : canRefund
          ? t("orders.actions.instead.refund")
          : canCancel
          ? t("orders.actions.instead.cancel")
          : undefined
      }
      instead={[canRefund && refund, canCancel && cancel].flatMap(
        (action) => action || []
      )}
    />
  )
}
