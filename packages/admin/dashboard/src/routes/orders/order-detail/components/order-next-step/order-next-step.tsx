import { HttpTypes } from "@medusajs/types"
import {
  Button,
  Container,
  Heading,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import {
  ComponentType,
  ReactNode,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { ArrowLongRight, CheckCircle } from "@medusajs/icons"

import { ActionMenu } from "../../../../../components/common/action-menu"
import { Thumbnail } from "../../../../../components/common/thumbnail"
import { PartBoundary } from "../../../../../components/utilities/part-boundary"
import {
  useIsEmptyOrderEdit,
  useMarkOrderFulfillmentAsDelivered,
} from "../../../../../hooks/api/orders"
import { useMarkOrderAsPaid } from "../../../../../hooks/api/payment-collections"
import { useCloseReturn, useReturns } from "../../../../../hooks/api/returns"
import { useDate } from "../../../../../hooks/use-date"
import { formatCurrency } from "../../../../../lib/format-currency"
import { isAmountLessThenRoundingError } from "../../../../../lib/money-amount-helpers"
import { getFulfillableQuantity } from "../../../../../lib/order-item"
import { isRefundedUnprepared } from "../../../../../lib/order-refunded"
import type { OrderUnpaidPartProps } from "../../../../../lib/order-parts"
import { getOutboundShippingMethods } from "../../../../../lib/orders"
import { isUnpaidCollection } from "../../../../../lib/payment"
import { useExtension } from "../../../../../providers/extension-provider"
import { ExtendedOrder, ExtendedOrderFulfillment } from "../../constants"
import { ActiveOrderClaimSection } from "../active-order-claim-section"
import { ActiveOrderExchangeSection } from "../active-order-exchange-section"
import { ActiveOrderReturnSection } from "../active-order-return-section"
import { useOrderActions } from "../order-actions"
import { OrderActiveEditSection } from "../order-active-edit-section"

type OrderNextStepProps = {
  order: HttpTypes.AdminOrder
  orderPreview?: HttpTypes.AdminOrderPreview
  /** Pagly: a plugin's return and exchange cards (`order.reversals`). */
  reversals?: ReactNode
}

/** What a plugin part in `order.details.next` receives. */
type NextStepPartProps = {
  data: HttpTypes.AdminOrder
  claim: (active: boolean) => void
}

const OPEN_CHANGE = new Set(["pending", "requested"])

/**
 * Pagly: the one thing the order waits on, right under its number. A plugin
 * part (a customer's request) claims the slot while it has something to ask;
 * otherwise the order's own step shows, in this order: an open edit, return,
 * exchange or claim; a return to receive; the payment; preparing; marking it
 * delivered. A plugin's return and exchange cards always show, over it. Nothing once there is nothing left to do.
 */
export const OrderNextStep = ({
  order,
  orderPreview,
  reversals,
}: OrderNextStepProps) => {
  const { getWidgets } = useExtension()
  const parts = getWidgets("order.details.next" as any) as ComponentType<NextStepPartProps>[]
  const [claims, setClaims] = useState<Record<number, boolean>>({})

  const claimers = useMemo(
    () =>
      parts.map((_, index) => (active: boolean) =>
        setClaims((current) =>
          current[index] === active ? current : { ...current, [index]: active }
        )
      ),
    // One stable claim per part for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parts.length]
  )

  const claimed = Object.values(claims).some(Boolean)

  return (
    <>
      {parts.map((Part, index) => (
        <Part key={index} data={order} claim={claimers[index]} />
      ))}
      {reversals}
      <OwnStep
        order={order}
        orderPreview={orderPreview}
        reversals={reversals}
        claimed={claimed}
      />
    </>
  )
}

/**
 * The page's own step. An open change stands alone, but for the payment owed
 * while it is an edit with no changes. Money and returns (a return to receive, a
 * payment owed) always show, even while a plugin part holds the slot; preparing
 * and marking delivered only when nothing else waits.
 */
const OwnStep = ({
  order,
  orderPreview,
  reversals,
  claimed,
}: OrderNextStepProps & { claimed: boolean }) => {
  const { returns = [] } = useReturns({
    status: ["requested", "partially_received"],
    order_id: order.id,
    fields: "+received_at",
  })

  const change = orderPreview?.order_change
  const isEmptyEdit = useIsEmptyOrderEdit(order.id, change)

  if (order.status === "canceled") {
    return null
  }

  const unpaid = order.payment_collections?.find(isUnpaidCollection)
  const pending = order.summary?.pending_difference || 0
  // An order made without a payment collection gets it when it's marked as paid.
  const owes =
    (!!unpaid || order.payment_collections?.length === 0) &&
    pending > 0 &&
    !isAmountLessThenRoundingError(pending, order.currency_code)

  if (change && OPEN_CHANGE.has(change.status as string)) {
    return (
      <>
        {/* An edit with no changes doesn't change what is owed. */}
        {owes && isEmptyEdit && (
          <div className="mb-4">
            <UnpaidStep order={order} collection={unpaid} />
          </div>
        )}
        <OrderActiveEditSection order={order} />
        <ActiveOrderClaimSection orderPreview={orderPreview!} />
        <ActiveOrderExchangeSection orderPreview={orderPreview!} />
        <ActiveOrderReturnSection orderPreview={orderPreview!} />
      </>
    )
  }

  // A plugin's cards receive the rest: a claim's return is core's.
  const receivable = returns.filter(
    (r) => !r.canceled_at && (!reversals || r.claim_id)
  )

  if (receivable.length || owes) {
    return (
      <>
        {!!receivable.length && (
          <ReceiveStep order={order} returns={receivable} />
        )}
        {owes && <UnpaidStep order={order} collection={unpaid} />}
      </>
    )
  }

  if (claimed) {
    return null
  }

  const unprepared = (requiresShipping: boolean) =>
    order.items.filter(
      (item) =>
        !!item.requires_shipping === requiresShipping &&
        getFulfillableQuantity(item) > 0
    )
  const toShip = unprepared(true)
  const toHand = toShip.length ? [] : unprepared(false)
  if ((toShip.length || toHand.length) && isRefundedUnprepared(order)) {
    return <RefundedStep order={order} requiresShipping={!!toShip.length} />
  }
  if (toShip.length || toHand.length) {
    return (
      <PrepareStep
        order={order}
        items={toShip.length ? toShip : toHand}
        requiresShipping={!!toShip.length}
      />
    )
  }

  const onItsWay = (order.fulfillments ?? []).find(
    (fulfillment) =>
      fulfillment.shipped_at &&
      !fulfillment.delivered_at &&
      !fulfillment.canceled_at
  )
  if (onItsWay) {
    return (
      <ShippedStep
        order={order as ExtendedOrder}
        fulfillment={onItsWay as ExtendedOrderFulfillment}
      />
    )
  }

  return null
}

/**
 * Pagly: true inside the order's progress card, where a step is the tinted
 * part under the stepper (title, the lines it's about, then its button)
 * instead of a card of its own.
 */
export const StepEmbedded = createContext(false)

const Step = ({
  title,
  detail,
  action,
  body,
}: {
  title: string
  detail?: ReactNode
  action: ReactNode
  /** What the step is about (the lines to prepare), shown when embedded. */
  body?: ReactNode
}) =>
  useContext(StepEmbedded) ? (
    <div
      className="flex flex-col gap-y-5 bg-[rgba(172,177,241,0.15)] p-5"
      data-testid="order-next-step"
    >
      <div>
        <Heading level="h2">{title}</Heading>
        {detail && (
          <Text size="small" className="text-ui-fg-subtle">
            {detail}
          </Text>
        )}
      </div>
      {body}
      <div className="flex gap-x-2">{action}</div>
    </div>
  ) : (
  <Container
    className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
    data-testid="order-next-step"
  >
    <div>
      <Heading level="h2">{title}</Heading>
      {detail && (
        <Text size="small" className="text-ui-fg-subtle">
          {detail}
        </Text>
      )}
    </div>
    <div className="flex gap-x-2 [&>*]:flex-1 sm:[&>*]:flex-none">{action}</div>
  </Container>
  )

/** Pagly: all its money went back and nothing left: the order is canceled, or somebody prepares it knowing that. */
const RefundedStep = ({
  order,
  requiresShipping,
}: {
  order: HttpTypes.AdminOrder
  requiresShipping: boolean
}) => {
  const { t } = useTranslation()
  const { cancel } = useOrderActions(order)

  return (
    <Step
      title={t("orders.nextStep.refunded.title")}
      detail={t("orders.nextStep.refunded.detail")}
      action={
        <>
          <Button size="small" variant="secondary" asChild>
            <Link
              to={`/orders/${order.id}/fulfillment?requires_shipping=${requiresShipping}`}
            >
              {t("orders.nextStep.refunded.prepare")}
            </Link>
          </Button>
          {cancel && !cancel.off && (
            <Button size="small" onClick={cancel.onClick}>
              {cancel.label}
            </Button>
          )}
        </>
      }
    />
  )
}

const PrepareStep = ({
  order,
  items,
  requiresShipping,
}: {
  order: HttpTypes.AdminOrder
  items: HttpTypes.AdminOrderLineItem[]
  requiresShipping: boolean
}) => {
  const { t } = useTranslation()
  const count = items.reduce(
    (sum, item) => sum + getFulfillableQuantity(item),
    0
  )
  const methods = requiresShipping
    ? [...new Set(getOutboundShippingMethods(order).map(({ name }) => name))]
    : []
  // Of several methods, which one is left isn't known once something that ships was prepared: no names then.
  const untouched = order.items.every(
    (item) => !item.requires_shipping || !item.detail.fulfilled_quantity
  )
  const method =
    methods.length === 1 || untouched ? methods.join(" + ") : undefined

  return (
    <Step
      title={t("orders.nextStep.prepare.title")}
      detail={
        method
          ? t("orders.nextStep.prepare.detail", { count, method })
          : t("general.items", { count })
      }
      body={
        <ul className="flex flex-col gap-y-2.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="bg-ui-bg-base flex items-center gap-x-3 rounded-[10px] border border-[rgba(172,177,241,0.5)] px-5 py-[15px]"
            >
              <Thumbnail size="large" src={item.thumbnail} />
              <div className="flex min-w-0 flex-1 flex-col">
                <Text size="small" leading="compact" weight="plus" className="truncate">
                  {item.product_title ?? item.title}
                </Text>
                <Text size="small" leading="compact" className="text-ui-fg-subtle truncate">
                  {[
                    item.variant_title && item.variant_title !== "Default variant"
                      ? item.variant_title
                      : null,
                    item.variant_sku,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </div>
              <Text size="small" weight="plus" className="tabular-nums">
                {t("orders.nextStep.prepare.quantity", {
                  count: getFulfillableQuantity(item),
                })}
              </Text>
            </li>
          ))}
        </ul>
      }
      action={
        <Button size="small" asChild>
          <Link
            to={`/orders/${order.id}/fulfillment?requires_shipping=${requiresShipping}`}
          >
            {t("orders.nextStep.prepare.action")}
          </Link>
        </Button>
      }
    />
  )
}

const ShippedStep = ({
  order,
  fulfillment,
}: {
  order: ExtendedOrder
  fulfillment: ExtendedOrderFulfillment
}) => {
  const { t } = useTranslation()
  const { getRelativeDate } = useDate()
  const prompt = usePrompt()
  const { mutateAsync: markAsDelivered } = useMarkOrderFulfillmentAsDelivered(
    order.id,
    fulfillment.id
  )
  const tracking = fulfillment.labels?.find((label) => label.tracking_number)
    ?.tracking_number

  const onDelivered = useCallback(async () => {
    const confirmed = await prompt({
      title: t("general.areYouSure"),
      description: t("orders.fulfillment.markAsDeliveredWarning"),
      confirmText: t("orders.fulfillment.markAsDelivered"),
      cancelText: t("orders.actions.goBack"),
      variant: "confirmation",
    })
    if (!confirmed) {
      return
    }
    await markAsDelivered(
      { no_notification: !!order.no_notification },
      {
        onSuccess: () =>
          toast.success(t("orders.fulfillment.toast.fulfillmentDelivered")),
        onError: (error) => toast.error(error.message),
      }
    )
  }, [prompt, t, markAsDelivered, order.no_notification])

  return (
    <Step
      title={t("orders.nextStep.shipped.title")}
      detail={[
        t("orders.nextStep.shipped.detail", {
          date: getRelativeDate(fulfillment.shipped_at!),
        }),
        tracking,
      ]
        .filter(Boolean)
        .join(" · ")}
      action={
        <Button size="small" variant="secondary" onClick={onDelivered}>
          {t("orders.nextStep.shipped.action")}
        </Button>
      }
    />
  )
}

/** Pagly: only what came in part is closed: with nothing in, it is canceled. */
const isPart = (r: HttpTypes.AdminReturn) => r.status === "partially_received"

const ReceiveStep = ({
  order,
  returns,
}: {
  order: HttpTypes.AdminOrder
  returns: HttpTypes.AdminReturn[]
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync: closeReturn } = useCloseReturn(order.id)
  const busy = useRef(false)
  const [only] = returns.length === 1 ? returns : []

  const onClose = async (id: string) => {
    // One press at a time.
    if (busy.current) {
      return
    }
    busy.current = true
    try {
      const confirmed = await prompt({
        title: t("general.areYouSure"),
        description: t("orders.returns.close.warning"),
        confirmText: t("orders.returns.close.action"),
        cancelText: t("actions.cancel"),
        variant: "confirmation",
      })
      if (!confirmed) {
        return
      }
      await closeReturn({ id })
      toast.success(t("orders.returns.close.success"))
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : t("errorBoundary.defaultTitle")
      )
    } finally {
      busy.current = false
    }
  }

  const named = returns.map((r) => {
    const [id, returnType] = r.exchange_id
      ? [r.exchange_id, "Exchange"]
      : r.claim_id
      ? [r.claim_id, "Claim"]
      : [r.id, "Return"]

    return { r, id: `#${id.slice(-7)}`, returnType }
  })

  return (
    <Step
      title={t(
        only && isPart(only)
          ? "orders.nextStep.receive.partTitle"
          : "orders.nextStep.receive.title"
      )}
      detail={t(
        only && isPart(only)
          ? "orders.nextStep.receive.partDetail"
          : "orders.nextStep.receive.detail"
      )}
      action={
        only ? (
          <>
            {isPart(only) && (
              <Button
                size="small"
                variant="secondary"
                onClick={() => onClose(only.id)}
              >
                {t("orders.returns.close.action")}
              </Button>
            )}
            <Button size="small" asChild>
              <Link to={`/orders/${order.id}/returns/${only.id}/receive`}>
                {t("orders.returns.receive.action")}
              </Link>
            </Button>
          </>
        ) : (
          // Several on their way back (a return and an exchange's, say): one menu, each by its id.
          <ActionMenu
            groups={[
              {
                actions: named.map(({ r, id, returnType }) => ({
                  label: t("orders.returns.receive.receiveItems", {
                    id,
                    returnType,
                  }),
                  icon: <ArrowLongRight />,
                  to: `/orders/${order.id}/returns/${r.id}/receive`,
                })),
              },
              {
                actions: named
                  .filter(({ r }) => isPart(r))
                  .map(({ r, id }) => ({
                    label: t("orders.returns.close.actionOf", { id }),
                    icon: <CheckCircle />,
                    onClick: () => onClose(r.id),
                  })),
              },
            ].filter(({ actions }) => actions.length)}
          >
            <Button size="small">{t("orders.returns.receive.action")}</Button>
          </ActionMenu>
        )
      }
    />
  )
}

const UnpaidStep = ({
  order,
  collection,
}: {
  order: HttpTypes.AdminOrder
  collection?: HttpTypes.AdminPaymentCollection
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync: markOrderAsPaid } = useMarkOrderAsPaid(order.id)
  const busy = useRef(false)
  const owed = collection
    ? (collection.amount as number)
    : order.summary.pending_difference
  const amount = formatCurrency(owed, order.currency_code)
  const { getWidgets } = useExtension()
  const [Part] = getWidgets(
    "order.unpaid"
  ) as ComponentType<OrderUnpaidPartProps>[]

  const markAsPaid = async (note?: string) => {
    const confirmed = await prompt({
      title: t("orders.payment.markAsPaid"),
      description: [t("orders.payment.markAsPaidPayment", { amount }), note]
        .filter(Boolean)
        .join(" "),
      confirmText: t("actions.confirm"),
      cancelText: t("actions.cancel"),
      variant: "confirmation",
    })
    if (!confirmed) {
      return
    }
    await markOrderAsPaid(owed, {
      onSuccess: (answer) => {
        if (answer && "changedTo" in answer) {
          toast.warning(
            t("orders.payment.markAsPaidAmountChanged", {
              amount: formatCurrency(answer.changedTo, order.currency_code),
            })
          )
        } else if (answer) {
          toast.success(
            t("orders.payment.markAsPaidPaymentSuccess", { amount })
          )
        }
      },
      onError: (error) => {
        toast.error(error.message)
      },
    })
  }

  // One press at a time: a second one would record the payment twice.
  const onPaid = async (note?: string) => {
    if (busy.current) {
      return
    }
    busy.current = true
    try {
      await markAsPaid(note)
    } finally {
      busy.current = false
    }
  }

  // Pagly: no CopyPaymentLink. The store has no /payment-collection page, so
  // the link a customer got opened a 404. A plugin's part has its own.
  const own = (
    <Step
      title={t("orders.nextStep.unpaid.title")}
      detail={t("orders.nextStep.unpaid.detail", { amount })}
      action={
        <Button size="small" onClick={() => onPaid()}>
          {t("orders.payment.markAsPaid")}
        </Button>
      }
    />
  )

  return Part ? (
    <PartBoundary key={order.id} fallback={own}>
      <Part order={order} owed={owed} markAsPaid={onPaid}>
        {own}
      </Part>
    </PartBoundary>
  ) : (
    own
  )
}
