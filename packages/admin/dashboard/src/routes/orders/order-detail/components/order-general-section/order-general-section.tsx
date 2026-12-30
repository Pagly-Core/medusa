import { ChevronLeft, ChevronRight } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Copy, IconButton } from "@medusajs/ui"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { PageHeader } from "../../../../../components/layout/pagly-page"
import {
  StatusBadge,
  StatusTone,
} from "../../../../../components/common/status-badge"
import { useOrders } from "../../../../../hooks/api/orders"
import { useDate } from "../../../../../hooks/use-date"
import {
  getCanceledOrderStatus,
  getOrderFulfillmentStatus,
  getOrderPaymentStatus,
} from "../../../../../lib/order-helpers"
import { ExtendedOrder } from "../../constants"
import { orderNumber } from "../../../../../lib/order-number"
import { isRefundedUnprepared } from "../../../../../lib/order-refunded"
import { OrderHeaderActions } from "./order-header-actions"

type OrderGeneralSectionProps = {
  order: ExtendedOrder
}

/**
 * Pagly: the page's header (Companion App), drawn by PageHeader: the order's
 * number with its badges, when, where and who, what can be done with it, and
 * arrows to the orders before and after it.
 */
export const OrderGeneralSection = ({ order }: OrderGeneralSectionProps) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()

  const customer =
    [order.customer?.first_name, order.customer?.last_name]
      .filter(Boolean)
      .join(" ") || order.email

  return (
    <PageHeader
      // Pagly: the store's own number (custom_display_id) when the order has one.
      title={t("orders.page.title", { number: orderNumber(order) })}
      badges={
        <>
          <Copy
            content={orderNumber(order) ?? ""}
            className="text-ui-fg-muted"
          />
          <OrderBadge order={order} />
          <PaymentBadge order={order} />
          {/* Pagly: nothing is prepared of a canceled order nor of one whose money all went back, which already say so. */}
          {order.status !== "canceled" && !isRefundedUnprepared(order) && (
            <FulfillmentBadge order={order} />
          )}
        </>
      }
      facts={[
        getFullDate({ date: order.created_at, includeTime: true }),
        order.sales_channel?.name,
        customer,
      ]}
      actions={<OrderHeaderActions order={order} />}
      corner={<Neighbours order={order} />}
    />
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
      <IconButton
        size="small"
        variant="primary"
        className="max-sm:size-11"
        asChild
      >
        <Link to={`/orders/${id}`} aria-label={label}>
          {icon}
        </Link>
      </IconButton>
    ) : (
      <IconButton
        size="small"
        variant="primary"
        className="max-sm:size-11"
        disabled
        aria-label={label}
      >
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

  return <StatusBadge tone={TONE[color] ?? "grey"}>{label}</StatusBadge>
}

const PaymentBadge = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()

  const { label, color } = getOrderPaymentStatus(t, order.payment_status)

  return <StatusBadge tone={TONE[color] ?? "grey"}>{label}</StatusBadge>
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
