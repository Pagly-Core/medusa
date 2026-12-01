import { ChevronLeft, ChevronRight, XCircle } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Copy, Heading, IconButton, Text, toast, usePrompt } from "@medusajs/ui"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ActionMenu } from "../../../../../components/common/action-menu"
import {
  StatusBadge,
  StatusTone,
} from "../../../../../components/common/status-badge"
import { useCancelOrder, useOrders } from "../../../../../hooks/api/orders"
import { useDate } from "../../../../../hooks/use-date"
import {
  getCanceledOrderStatus,
  getOrderFulfillmentStatus,
  getOrderPaymentStatus,
} from "../../../../../lib/order-helpers"
import { ExtendedOrder } from "../../constants"
import { orderNumber } from "../../../../../lib/order-number"

type OrderGeneralSectionProps = {
  order: ExtendedOrder
}

export const OrderGeneralSection = ({ order }: OrderGeneralSectionProps) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { getFullDate } = useDate()

  const { mutateAsync: cancelOrder } = useCancelOrder(order.id)
  const customer =
    [order.customer?.first_name, order.customer?.last_name]
      .filter(Boolean)
      .join(" ") || order.email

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

  // Pagly: the page's header (Companion App): the order's number with its
  // badges, when and where, and arrows to the orders before and after it.
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-[240px] flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <div className="flex items-center gap-x-1">
            {/* Pagly: the store's own number (custom_display_id) when the order has one. */}
            <Heading className="text-[18px] leading-[25px]">
              {t("orders.page.title", { number: orderNumber(order) })}
            </Heading>
            <Copy content={orderNumber(order) ?? ""} className="text-ui-fg-muted" />
          </div>
          <OrderBadge order={order} />
          <PaymentBadge order={order} />
          <FulfillmentBadge order={order} />
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {[
            getFullDate({ date: order.created_at, includeTime: true }),
            order.sales_channel?.name,
            customer,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </div>
      <div className="flex items-center gap-x-2.5">
        <Neighbours order={order} />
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
      </div>
    </div>
  )
}

/** The orders placed just before and after this one, as two arrows. */
const Neighbours = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()
  const at = new Date(order.created_at).toISOString()
  const { orders: before } = useOrders({
    limit: 1,
    fields: "id",
    order: "-created_at",
    created_at: { $lt: at },
  } as any)
  const { orders: after } = useOrders({
    limit: 1,
    fields: "id",
    order: "created_at",
    created_at: { $gt: at },
  } as any)
  const arrow = (id: string | undefined, label: string, icon: JSX.Element) =>
    id ? (
      <IconButton size="small" variant="primary" asChild>
        <Link to={`/orders/${id}`} aria-label={label}>
          {icon}
        </Link>
      </IconButton>
    ) : (
      <IconButton size="small" variant="primary" disabled aria-label={label}>
        {icon}
      </IconButton>
    )

  return (
    <div className="flex items-center gap-x-1.5">
      {arrow(before?.[0]?.id, t("orders.page.previous"), <ChevronLeft />)}
      {arrow(after?.[0]?.id, t("orders.page.next"), <ChevronRight />)}
    </div>
  )
}

const TONE: Record<string, StatusTone> = {
  red: "red",
  orange: "amber",
  green: "green",
  grey: "grey",
  blue: "blue",
}

const FulfillmentBadge = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()

  const { label, color } = getOrderFulfillmentStatus(
    t,
    order.fulfillment_status
  )

  return (
    <StatusBadge tone={TONE[color] ?? "grey"}>{label}</StatusBadge>
  )
}

const PaymentBadge = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()

  const { label, color } = getOrderPaymentStatus(t, order.payment_status)

  return (
    <StatusBadge tone={TONE[color] ?? "grey"}>{label}</StatusBadge>
  )
}

const OrderBadge = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()
  const orderStatus = getCanceledOrderStatus(t, order.status)

  if (!orderStatus) {
    return null
  }

  return (
    <StatusBadge tone={TONE[orderStatus.color] ?? "grey"}>
      {orderStatus.label}
    </StatusBadge>
  )
}
