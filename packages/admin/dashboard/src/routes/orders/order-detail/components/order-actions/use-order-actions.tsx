import {
  ArrowPath,
  ArrowUturnLeft,
  ExclamationCircle,
  PencilSquare,
  User,
  XCircle,
} from "@medusajs/icons"
import { AdminOrder, HttpTypes } from "@medusajs/types"
import { toast, usePrompt } from "@medusajs/ui"
import { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  useCancelOrder,
  useOrderPreview,
} from "../../../../../hooks/api/orders"
import { useOrderOwed } from "../../../../../hooks/use-order-owed"
import { useUnitsKeptByClaims } from "../../../../../hooks/use-units-kept-by-claims"
import { isAmountLessThenRoundingError } from "../../../../../lib/money-amount-helpers"
import { orderNumber } from "../../../../../lib/order-number"
import { orderOwed } from "../../../../../lib/order-owed"
import { getPaymentsFromOrder } from "../../../../../lib/orders"
import { getRefundablePayments } from "../../../../../lib/payment"
import { getReturnableQuantity, getSentQuantity } from "../../../../../lib/rma"
import { useExtension } from "../../../../../providers/extension-provider"

/** Something that can be done with an order. `off` says why it can't be done now. */
export type OrderAction = {
  label: string
  icon: ReactNode
  off?: string
} & ({ to: string; onClick?: never } | { onClick: () => void; to?: never })

/**
 * Pagly: the payments that can be refunded now. A canceled order gives back
 * only what it owes, so without a debt it has none.
 */
export const useRefundablePayments = (
  order: AdminOrder
): HttpTypes.AdminPayment[] => {
  const { owed, isLoading } = useOrderOwed(order.id)

  if (
    order.status === "canceled" &&
    (isLoading ||
      isAmountLessThenRoundingError(
        orderOwed(order, owed).now,
        order.currency_code
      ))
  ) {
    return []
  }

  return getRefundablePayments(order)
}

/** Asks, then cancels the order. */
const useCancel = (order: AdminOrder) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync: cancelOrder } = useCancelOrder(order.id)

  return async () => {
    const confirmed = await prompt({
      title: t("general.areYouSure"),
      description: t("orders.cancelWarning", { id: orderNumber(order) ?? "" }),
      confirmText: t("orders.actions.cancelOrder"),
      cancelText: t("orders.actions.goBack"),
    })

    if (!confirmed) {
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
}

/**
 * Pagly: what can be done with the order, read by every place that offers it
 * (the header, "Más acciones" and the cards), so they never disagree. One left
 * out is not for this order at all; one with `off` waits, and says for what.
 */
export const useOrderActions = (order: AdminOrder) => {
  const { t } = useTranslation()
  const { getWidgets } = useExtension()
  const { order: preview } = useOrderPreview(order.id)
  const unitsKept = useUnitsKeptByClaims(order.id)
  const refundable = useRefundablePayments(order)
  const onCancel = useCancel(order)

  const at = `/orders/${order.id}`
  const canceled = order.status === "canceled"
  const change = preview?.order_change
  const isEditing = change?.change_type === "edit"
  const unfinished = t("orders.actions.off.openChange")

  const isUnsent = !order.items.some((item) => getSentQuantity(item))
  const nothingToReturn = isUnsent
    ? t("orders.reversal.nothingSent")
    : order.items.every(
        (item) => !(getReturnableQuantity(item, unitsKept[item.id]) > 0)
      )
    ? t("orders.reversal.nothingLeft")
    : undefined

  const refund: OrderAction | undefined =
    canceled && !refundable.length
      ? undefined
      : {
          label: t("orders.payment.refundAction"),
          icon: <ArrowUturnLeft />,
          // With several to choose from, the panel asks which.
          to:
            refundable.length === 1
              ? `${at}/refund?paymentId=${refundable[0].id}`
              : `${at}/refund`,
          off: refundable.length
            ? undefined
            : getPaymentsFromOrder(order).some((p) => p.captured_at)
            ? t("orders.actions.off.allRefunded")
            : t("orders.actions.off.nothingPaid"),
        }

  if (canceled) {
    return { refund, isUnsent }
  }

  // A plugin's screen, in place of core's return and exchange forms. A change
  // left half made doesn't turn it off: the screen says which, with a way out.
  const hasReversal = !!getWidgets("order.reversal").length

  const giveBack: OrderAction = hasReversal
    ? {
        label: t("orders.reversal.create"),
        icon: <ArrowUturnLeft />,
        to: `${at}/reversal`,
        off: nothingToReturn,
      }
    : {
        label: t("orders.returns.create"),
        icon: <ArrowUturnLeft />,
        to: `${at}/returns`,
        off:
          nothingToReturn ??
          (isEditing || change?.exchange_id || change?.claim_id
            ? unfinished
            : undefined),
      }

  const exchange: OrderAction | undefined = hasReversal
    ? undefined
    : {
        label: t(
          change?.exchange_id
            ? "orders.exchanges.manage"
            : "orders.exchanges.create"
        ),
        icon: <ArrowPath />,
        to: `${at}/exchanges`,
        off:
          nothingToReturn ??
          (isEditing ||
          change?.claim_id ||
          (change?.return_id && !change.exchange_id)
            ? unfinished
            : undefined),
      }

  const claim: OrderAction = {
    label: t(
      change?.claim_id ? "orders.claims.manage" : "orders.claims.create"
    ),
    icon: <ExclamationCircle />,
    to: `${at}/claims`,
    off:
      nothingToReturn ??
      (isEditing ||
      change?.exchange_id ||
      (change?.return_id && !change.claim_id)
        ? unfinished
        : undefined),
  }

  const edit: OrderAction = {
    label: t(
      isEditing && change?.status === "pending"
        ? "orders.summary.editOrderContinue"
        : "orders.summary.editOrder"
    ),
    icon: <PencilSquare />,
    to: `${at}/edits`,
    off:
      change && (!isEditing || change.status === "requested")
        ? unfinished
        : undefined,
  }

  const transfer: OrderAction = {
    label: t("orders.actions.transfer"),
    icon: <User />,
    to: `${at}/transfer`,
  }

  // What the server refuses to cancel, in its order (`cancelValidateOrder`).
  const live = (order.fulfillments ?? []).filter(
    (fulfillment) => !fulfillment.canceled_at
  )
  const cancel: OrderAction = {
    label: t("orders.actions.cancelOrder"),
    icon: <XCircle />,
    onClick: onCancel,
    off:
      order.status === "completed"
        ? t("orders.actions.off.completed")
        : live.some((f) => f.shipped_at || f.delivered_at)
        ? t("orders.actions.off.sent")
        : live.length
        ? t("orders.actions.off.prepared")
        : change
        ? unfinished
        : undefined,
  }

  return {
    refund,
    giveBack,
    exchange,
    claim,
    edit,
    transfer,
    cancel,
    /** Nothing left for the customer yet. */
    isUnsent,
  }
}

export type OrderActions = ReturnType<typeof useOrderActions>
