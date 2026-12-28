import {
  ArrowPath,
  ArrowUturnLeft,
  ExclamationCircle,
  PencilSquare,
  User,
  XCircle,
} from "@medusajs/icons"
import { AdminOrder } from "@medusajs/types"
import { toast, usePrompt } from "@medusajs/ui"
import { ReactNode, useRef } from "react"
import { useTranslation } from "react-i18next"

import {
  useCancelOrder,
  useOrderPreview,
} from "../../../../../hooks/api/orders"
import { useOrderOwed } from "../../../../../hooks/use-order-owed"
import { useUnitsKeptByClaims } from "../../../../../hooks/use-units-kept-by-claims"
import { isAmountLessThenRoundingError } from "../../../../../lib/money-amount-helpers"
import { cancelWords } from "../../../../../lib/order-cancel"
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

const KINDS = ["edit", "return", "exchange", "claim", "transfer"] as const

/** Pagly: the change left half made, by its name. Undefined when there is none. */
const useUnfinished = (order: AdminOrder) => {
  const { t } = useTranslation()
  const { order: preview } = useOrderPreview(order.id)
  const change = preview?.order_change

  const kind = KINDS.find(
    // Core writes a return's as "return_request" or "return_receive".
    (type) => change?.change_type?.startsWith(type)
  )

  return {
    change,
    unfinished: change
      ? t(`orders.actions.off.open.${kind ?? "other"}`)
      : undefined,
  }
}

/**
 * Pagly: which payments can be refunded now, and why none can. The server
 * takes what the order owes at any time. More than that it refuses over a
 * canceled order, and while a change is half made.
 */
export const useOrderRefund = (order: AdminOrder) => {
  const { t } = useTranslation()
  const { owed, isLoading } = useOrderOwed(order.id)
  const { unfinished } = useUnfinished(order)

  const payments = getRefundablePayments(order)
  const owes = !isAmountLessThenRoundingError(
    orderOwed(order, owed).now,
    order.currency_code
  )

  if (order.status === "canceled" && (isLoading || !owes)) {
    return { payments: [], isOffered: false }
  }

  return {
    payments,
    isOffered: true,
    // Saldo opens a change of its own, so it waits for the one half made too.
    off: payments.length
      ? owes
        ? undefined
        : unfinished
      : owes
      ? unfinished
      : getPaymentsFromOrder(order).some((payment) => payment.captured_at)
      ? t("orders.actions.off.allRefunded")
      : t("orders.actions.off.nothingPaid"),
  }
}

/** Asks, then cancels the order. */
const useCancel = (order: AdminOrder) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync: cancelOrder } = useCancelOrder(order.id)
  const { readCancel } = useOrderOwed(order.id)
  const isAsking = useRef(false)

  const ask = async () => {
    // Pagly: what goes back and where, and what a gift card already spent keeps.
    const gives = await readCancel()
    const id = orderNumber(order) ?? ""
    const money = gives && cancelWords(t, gives, order.currency_code)

    return prompt({
      title: money
        ? t("orders.cancelGives.title", { id })
        : t("general.areYouSure"),
      description: money ?? t("orders.cancelWarning", { id }),
      confirmText: t("orders.actions.cancelOrder"),
      cancelText: t("orders.actions.goBack"),
    })
  }

  return async () => {
    if (isAsking.current) {
      return
    }

    isAsking.current = true
    const confirmed = await ask().finally(() => (isAsking.current = false))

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
  const { change, unfinished } = useUnfinished(order)
  const unitsKept = useUnitsKeptByClaims(order.id)
  const refunds = useOrderRefund(order)
  const onCancel = useCancel(order)

  const at = `/orders/${order.id}`
  const canceled = order.status === "canceled"
  const isEditing = change?.change_type === "edit"

  const isUnsent = !order.items.some((item) => getSentQuantity(item))
  const nothingToReturn = isUnsent
    ? t("orders.reversal.nothingSent")
    : order.items.every(
        (item) => !(getReturnableQuantity(item, unitsKept[item.id]) > 0)
      )
    ? t("orders.reversal.nothingLeft")
    : undefined

  const refund: OrderAction | undefined = refunds.isOffered
    ? {
        label: t("orders.payment.refundAction"),
        icon: <ArrowUturnLeft />,
        // With several to choose from, the panel asks which.
        to:
          refunds.payments.length === 1
            ? `${at}/refund?paymentId=${refunds.payments[0].id}`
            : `${at}/refund`,
        off: refunds.off,
      }
    : undefined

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
          (change?.change_type === "return_request" ? undefined : unfinished),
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
        off: nothingToReturn ?? (change?.exchange_id ? undefined : unfinished),
      }

  const claim: OrderAction = {
    label: t(
      change?.claim_id ? "orders.claims.manage" : "orders.claims.create"
    ),
    icon: <ExclamationCircle />,
    to: `${at}/claims`,
    off: nothingToReturn ?? (change?.claim_id ? undefined : unfinished),
  }

  const edit: OrderAction = {
    label: t(
      isEditing && change?.status === "pending"
        ? "orders.summary.editOrderContinue"
        : "orders.summary.editOrder"
    ),
    icon: <PencilSquare />,
    to: `${at}/edits`,
    off: isEditing && change?.status !== "requested" ? undefined : unfinished,
  }

  const transfer: OrderAction = {
    label: t("orders.actions.transfer"),
    icon: <User />,
    to: `${at}/transfer`,
    off: unfinished,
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
        : unfinished,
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
