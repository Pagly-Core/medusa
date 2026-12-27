import { ComponentType } from "react"
import { OrderCreditLineDTO } from "@medusajs/types"
import {
  ArrowDownRightMini,
  ArrowUturnLeft,
  DocumentText,
} from "@medusajs/icons"
import { AdminPayment, HttpTypes } from "@medusajs/types"
import {
  Badge,
  Button,
  Container,
  Heading,
  StatusBadge,
  Text,
  toast,
  Tooltip,
  usePrompt,
} from "@medusajs/ui"
import { Trans, useTranslation } from "react-i18next"
import DisplayId from "../../../../../components/common/display-id/display-id"
import {
  useCapturePayment,
  useAuthorizePaymentSession,
} from "../../../../../hooks/api"
import { useDate } from "../../../../../hooks/use-date"
import { formatCurrency } from "../../../../../lib/format-currency"
import { paymentMethodLabel } from "../../../../../lib/payment-method-label"
import { useExtension } from "../../../../../providers/extension-provider"
import {
  getLocaleAmount,
  getSignedAmount,
} from "../../../../../lib/money-amount-helpers"
import { getPaymentsFromOrder } from "../../../../../lib/orders"
import { seededRefundReason } from "../../../../../lib/seeded-names"
import { ExtendedOrder, ExtendedRefund } from "../../constants"
import { OrderActionButton, useOrderRefund } from "../order-actions"
import {
  getCreditKind,
  getCreditsGivenBack,
  OTHER_CREDIT_LABEL,
} from "../order-summary-section/credit-kinds"

type OrderPaymentSectionProps = {
  order: ExtendedOrder
}

export const OrderPaymentSection = ({ order }: OrderPaymentSectionProps) => {
  const payments = getPaymentsFromOrder(order)

  const refunds = payments
    .map((payment) => payment?.refunds)
    .flat(1)
    .filter(Boolean) as ExtendedRefund[]

  return (
    <Container className="divide-y divide-dashed p-0">
      <Header order={order} />

      <PaymentBreakdown
        order={order}
        payments={payments}
        refunds={refunds}
        currencyCode={order.currency_code}
      />

      {/* Pagly: the paid and pending totals live in Productos, the status in the header. */}
      <PaymentParts order={order} />
    </Container>
  )
}

/** What a plugin part in `order.details.payment` receives. */
type PaymentPartProps = { data: ExtendedOrder }

/** Pagly: plugin payment parts (the card in words, the receipts) inside the card. */
const PaymentParts = ({ order }: { order: ExtendedOrder }) => {
  const { getWidgets } = useExtension()
  const parts = getWidgets(
    "order.details.payment" as any
  ) as ComponentType<PaymentPartProps>[]

  return (
    <>
      {parts.map((Part, index) => (
        <Part key={index} data={order} />
      ))}
    </>
  )
}

const Header = ({ order: _order }: { order: ExtendedOrder }) => {
  const { t } = useTranslation()

  return (
    <div className="flex items-center justify-between px-6 py-4">
      <Heading level="h2">{t("orders.payment.title")}</Heading>
    </div>
  )
}

const Refund = ({
  refund,
  currencyCode,
}: {
  refund: HttpTypes.AdminRefund
  currencyCode: string
}) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const RefundReasonBadge = refund?.refund_reason && (
    <Badge
      size="2xsmall"
      // Pagly: no capitalize; reasons read in sentence case. A long one wraps, and the badge grows with it.
      className="h-auto min-w-0 max-w-full cursor-default select-none whitespace-normal rounded-[10px] leading-[18px] [overflow-wrap:anywhere]"
      rounded="full"
    >
      {/* Pagly: the reasons core seeds read in the admin's language (F-254). */}
      {seededRefundReason(t, refund.refund_reason.label)}
    </Badge>
  )

  const RefundNoteIndicator = refund.note && (
    <Tooltip content={refund.note}>
      <DocumentText className="text-ui-tag-neutral-icon ml-1 inline" />
    </Tooltip>
  )

  return (
    // Pagly: on a phone the reason goes under the date, which has the room the amount leaves.
    <div className="bg-ui-bg-subtle text-ui-fg-subtle grid grid-cols-[1fr_auto] items-center gap-x-4 px-6 py-4 sm:grid-cols-[1fr_1fr_1fr_92px]">
      <div className="flex flex-row">
        <div className="self-center pr-3">
          <ArrowDownRightMini className="text-ui-fg-muted" />
        </div>
        <div>
          <Text size="small" leading="compact" weight="plus">
            {t("orders.payment.refund")} {RefundNoteIndicator}
          </Text>
          <Text size="small" leading="compact">
            {getFullDate({ date: refund.created_at, includeTime: true })}
          </Text>
        </div>
      </div>
      <div className="col-span-2 col-start-1 row-start-2 flex min-w-0 items-center pl-[27px] sm:col-span-1 sm:col-start-auto sm:row-start-auto sm:justify-end sm:pl-0">
        {RefundReasonBadge}
      </div>
      <div className="flex items-center justify-end">
        <Text size="small" leading="compact" className="whitespace-nowrap">
          {getSignedAmount(-(refund.amount as number), currencyCode)}
        </Text>
      </div>
    </div>
  )
}

const Payment = ({
  order,
  payment,
  refunds,
  canRefund,
  refundOff,
  currencyCode,
}: {
  order: ExtendedOrder
  payment: HttpTypes.AdminPayment
  refunds: HttpTypes.AdminRefund[]
  canRefund: boolean
  /** Why not now, though it could be refunded. */
  refundOff?: string
  currencyCode: string
}) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const prompt = usePrompt()
  const { mutateAsync } = useCapturePayment(order.id, payment.id)

  const handleCapture = async () => {
    const res = await prompt({
      title: t("orders.payment.capture"),
      description: t("orders.payment.capturePayment", {
        amount: formatCurrency(payment.amount as number, currencyCode),
      }),
      confirmText: t("actions.confirm"),
      cancelText: t("actions.cancel"),
      variant: "confirmation",
    })

    if (!res) {
      return
    }

    await mutateAsync(
      { amount: payment.amount as number },
      {
        onSuccess: () => {
          toast.success(
            t("orders.payment.capturePaymentSuccess", {
              amount: formatCurrency(payment.amount as number, currencyCode),
            })
          )
        },
        onError: (error) => {
          toast.error(error.message)
        },
      }
    )
  }

  const getPaymentStatusAttributes = (payment: AdminPayment) => {
    if (payment.canceled_at) {
      return [t("orders.payment.status.canceled"), "red"]
    } else if (payment.captured_at) {
      return [t("orders.payment.status.captured"), "green"]
    } else {
      return [t("orders.payment.status.pending"), "orange"]
    }
  }

  const [status, color] = getPaymentStatusAttributes(payment) as [
    string,
    "green" | "orange" | "red"
  ]

  const showCapture =
    payment.captured_at === null && payment.canceled_at === null

  return (
    <div className="divide-y divide-dashed">
      {/* Pagly: every row ends in a column as wide as "Reembolsar", so the amounts line up. On a phone it goes under them. */}
      <div className="text-ui-fg-subtle grid grid-cols-[1fr_auto] items-center gap-x-4 px-6 py-4 sm:grid-cols-[1fr_1fr_1fr_1fr_92px]">
        <div className="w-full min-w-[60px] overflow-hidden max-sm:row-span-2">
          <Text
            size="small"
            leading="compact"
            weight="plus"
            className="truncate"
          >
            <DisplayId id={payment.id} />
          </Text>
          <Text size="small" leading="compact">
            {getFullDate({
              date: payment.created_at as string,
              includeTime: true,
            })}
          </Text>
        </div>
        <div className="hidden items-center justify-end sm:flex">
          <Text size="small" leading="compact">
            {paymentMethodLabel(
              t("orders.payment.manualProvider"),
              payment.provider_id
            )}
          </Text>
        </div>
        <div className="flex items-center justify-end max-sm:col-start-2 max-sm:row-start-2">
          <StatusBadge color={color} className="text-nowrap">
            {status}
          </StatusBadge>
        </div>
        <div className="flex items-center justify-end max-sm:col-start-2 max-sm:row-start-1">
          <Text size="small" leading="compact">
            {getLocaleAmount(payment.amount as number, payment.currency_code)}
          </Text>
        </div>
        {canRefund && (
          <OrderActionButton
            action={{
              label: t("orders.payment.refundAction"),
              icon: <ArrowUturnLeft />,
              to: `/orders/${order.id}/refund?paymentId=${payment.id}`,
              off: refundOff,
            }}
            className="max-sm:col-span-2 max-sm:mt-3.5 max-sm:w-full sm:justify-self-end"
          />
        )}
      </div>
      {showCapture && (
        <div className="bg-ui-bg-subtle flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-x-2">
            <ArrowDownRightMini className="text-ui-fg-muted shrink-0" />
            <Text size="small" leading="compact">
              <Trans
                i18nKey="orders.payment.isReadyToBeCaptured"
                components={[<DisplayId key={payment.id} id={payment.id} />]}
              />
            </Text>
          </div>

          <Button
            className="shrink-0"
            size="small"
            variant="secondary"
            onClick={handleCapture}
          >
            <span className="hidden sm:block">
              {t("orders.payment.capture")}
            </span>
            <span className="sm:hidden">
              {t("orders.payment.capture_short")}
            </span>
          </Button>
        </div>
      )}
      {refunds.map((refund) => (
        <Refund key={refund.id} refund={refund} currencyCode={currencyCode} />
      ))}
    </div>
  )
}

/** Pagly: money that went back outside the payments, named by its kind: never by the line's own reference. */
const CreditLine = ({
  creditLine,
  currencyCode,
}: {
  creditLine: OrderCreditLineDTO
  currencyCode: string
}) => {
  const { t } = useTranslation()
  const { getFullDate } = useDate()
  const labelKey =
    getCreditKind(creditLine.reference)?.labelKey ?? OTHER_CREDIT_LABEL

  return (
    <div
      data-testid="order-credit-line-refund"
      className="text-ui-fg-subtle grid grid-cols-[1fr_auto] items-center gap-x-4 px-6 py-4 sm:grid-cols-[1fr_auto_92px]"
    >
      <div>
        <Text size="small" leading="compact" weight="plus">
          {t(labelKey as any)}
        </Text>
        <Text size="small" leading="compact">
          {getFullDate({
            date: creditLine.created_at as unknown as string,
            includeTime: true,
          })}
        </Text>
      </div>
      <div className="flex items-center justify-end">
        <Text size="small" leading="compact" className="whitespace-nowrap">
          {getSignedAmount(creditLine.amount as number, currencyCode)}
        </Text>
      </div>
    </div>
  )
}

const PendingAuthorizationBanner = ({
  order,
  sessionId,
}: {
  order: HttpTypes.AdminOrder
  sessionId: string
}) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useAuthorizePaymentSession(
    order.id,
    sessionId
  )

  const handleCheckStatus = async () => {
    await mutateAsync(undefined, {
      onSuccess: ({ is_authorized }) => {
        if (is_authorized) {
          toast.success(t("orders.payment.checkStatusSuccess"))
        } else {
          toast.info(t("orders.payment.stillPending"))
        }
      },
      onError: (error) => {
        toast.error(error.message)
      },
    })
  }

  return (
    <div className="bg-ui-bg-subtle flex items-center justify-between px-6 py-4">
      <div className="flex items-center gap-x-2">
        <ArrowDownRightMini className="text-ui-fg-muted shrink-0" />
        <Text size="small" leading="compact">
          {t("orders.payment.pendingAuthorization")}
        </Text>
      </div>

      <Button
        className="shrink-0"
        size="small"
        variant="secondary"
        onClick={handleCheckStatus}
        disabled={isPending}
      >
        {t("orders.payment.checkStatus")}
      </Button>
    </div>
  )
}

const PaymentBreakdown = ({
  order,
  payments,
  refunds,
  currencyCode,
}: {
  order: ExtendedOrder
  payments: HttpTypes.AdminPayment[]
  refunds: ExtendedRefund[]
  currencyCode: string
}) => {
  const refund = useOrderRefund(order)
  const refundable = new Set(refund.payments.map(({ id }) => id))
  const pendingAuthSessions = (order.payment_collections ?? []).flatMap((pc) =>
    ((pc as any).payment_sessions ?? [])
      .filter((s: any) => s.status === "pending_authorization")
      .map((s: any) => ({ session_id: s.id }))
  )

  /**
   * Refunds that are not associated with a payment.
   */
  const orderRefunds = refunds.filter((refund) => refund.payment_id === null)
  // Pagly: only the lines that say money went back.
  const creditLineRefunds = getCreditsGivenBack(order.credit_lines ?? [])

  const entries = [...orderRefunds, ...payments, ...creditLineRefunds]
    .sort((a, b) => {
      return (
        new Date(a.created_at as string).getTime() -
        new Date(b.created_at as string).getTime()
      )
    })
    .map((entry) => {
      let type = entry.id.startsWith("pay_") ? "payment" : "refund"

      if (entry.id.startsWith("ordcl_")) {
        type = "credit_line_refund"
      }

      return { event: entry, type }
    }) as (
    | { type: "payment"; event: HttpTypes.AdminPayment }
    | { type: "refund"; event: HttpTypes.AdminRefund }
    | {
        type: "credit_line_refund"
        event: OrderCreditLineDTO
      }
  )[]

  return (
    <div className="flex flex-col divide-y divide-dashed">
      {pendingAuthSessions.map(({ session_id }) => (
        <PendingAuthorizationBanner
          key={session_id}
          order={order}
          sessionId={session_id}
        />
      ))}
      {entries.map(({ type, event }) => {
        switch (type) {
          case "payment":
            return (
              <Payment
                key={event.id}
                order={order}
                payment={event}
                canRefund={refundable.has(event.id)}
                refundOff={refund.off}
                refunds={refunds.filter(
                  (refund) => refund.payment_id === event.id
                )}
                currencyCode={currencyCode}
              />
            )
          case "refund":
            return (
              <Refund
                key={event.id}
                refund={event}
                currencyCode={currencyCode}
              />
            )
          case "credit_line_refund":
            return (
              <CreditLine
                key={event.id}
                creditLine={event}
                currencyCode={currencyCode}
              />
            )
        }
      })}
    </div>
  )
}
