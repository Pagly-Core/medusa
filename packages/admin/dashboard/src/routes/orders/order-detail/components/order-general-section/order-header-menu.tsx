import { XCircle } from "@medusajs/icons"
import { toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { useCancelOrder } from "../../../../../hooks/api/orders"
import { orderNumber } from "../../../../../lib/order-number"
import { ExtendedOrder } from "../../constants"

/** Pagly: the order's "…" menu, drawn in the page header. */
export const OrderHeaderMenu = ({ order }: { order: ExtendedOrder }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()

  const { mutateAsync: cancelOrder } = useCancelOrder(order.id)

  const handleCancel = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("orders.cancelWarning", {
        id: orderNumber(order) ?? "",
      }),
      confirmText: t("actions.continue"),
      cancelText: t("actions.cancel"),
    })

    if (!res) {
      return
    }

    await cancelOrder(undefined, {
      onSuccess: () => {
        toast.success(t("orders.orderCanceled"))
      },
      onError: (e) => {
        toast.error(e.message)
      },
    })
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              label: t("actions.cancel"),
              onClick: handleCancel,
              disabled: !!order.canceled_at,
              icon: <XCircle />,
            },
          ],
        },
      ]}
    />
  )
}
