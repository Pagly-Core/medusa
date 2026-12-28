import { TruckFast } from "@medusajs/icons"
import {
  Button,
  Container,
  Copy,
  Heading,
  Label,
  Prompt,
  StatusBadge,
  Switch,
  Text,
  Tooltip,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { format } from "date-fns"
import { ComponentType, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"
import { Skeleton } from "../../../../../components/common/skeleton"
import { PartBoundary } from "../../../../../components/utilities/part-boundary"
import {
  useCancelOrderFulfillment,
  useMarkOrderFulfillmentAsDelivered,
} from "../../../../../hooks/api/orders"
import { useStockLocation } from "../../../../../hooks/api/stock-locations"
import { getVariantTitle } from "../../../../../lib/default-names"
import { printableLabels } from "../../../../../lib/label-address"
import type { OrderShipmentPrintPartProps } from "../../../../../lib/order-parts"
import { getFulfillableQuantity } from "../../../../../lib/order-item"
import { isRefundedUnprepared } from "../../../../../lib/order-refunded"
import { getOutboundShippingMethods } from "../../../../../lib/orders"
import { useExtension } from "../../../../../providers/extension-provider"
import { FulfillmentSetType } from "../../../../locations/common/constants"
import { ExtendedOrderFulfillment, ExtendedOrder } from "../../constants"
import ShippingInfoPopover from "../order-summary-section/shipping-info-popover"

type OrderFulfillmentSectionProps = {
  order: ExtendedOrder
}

/** Pagly: a button is a finger tall on a phone. */
const TOUCH = "max-md:min-h-11"

/** What a plugin part in `order.details.shipping` receives. */
type ShippingPartProps = { data: ExtendedOrder }

/**
 * Pagly: one Envío card in the main column, where its buttons are. It says
 * how the order ships, one line per method, then each shipment once: its status, its
 * guía (the tracking link), and its buttons. The products and where they
 * leave from show only when a shipment carries part of the order, and the
 * address lives in Cliente. Plugin parts (a carrier's "Crear envío") sit
 * inside it.
 */
export const OrderFulfillmentSection = ({
  order,
}: OrderFulfillmentSectionProps) => {
  const { t } = useTranslation()
  const { getWidgets } = useExtension()
  const parts = getWidgets(
    "order.details.shipping" as any
  ) as ComponentType<ShippingPartProps>[]

  const fulfillments = order.fulfillments || []
  // A canceled shipment still shows (its guía struck through) but isn't
  // counted: one redone in full is "the" shipment again.
  const live = fulfillments.filter((f) => !f.canceled_at)
  const methods = getOutboundShippingMethods(order)
  // Pagly: with all its money given back, preparing it is offered by the next step alone, which says so.
  const open = order.status !== "canceled"
  const offers = open && !isRefundedUnprepared(order)
  const toPrepare = (requiresShipping: boolean) =>
    offers &&
    order.items.some(
      (item) =>
        !!item.requires_shipping === requiresShipping &&
        getFulfillableQuantity(item) > 0
    )
  // What ships and what doesn't are prepared apart: with both, each says which.
  const kinds = [true, false].filter(toPrepare)

  // Nothing ships, nothing to prepare and no plugin to say anything: no
  // card with a lone title in the main column.
  // (A canceled order's plugin parts have nothing to ship either.)
  if (
    !methods.length &&
    !fulfillments.length &&
    !kinds.length &&
    (!open || !parts.length)
  ) {
    return null
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-6 py-4">
        <div className="flex items-center gap-x-2">
          <TruckFast className="text-ui-fg-muted" />
          <Heading level="h2">{t("orders.shipping.title")}</Heading>
        </div>
        {!!kinds.length && (
          <div className="flex flex-wrap items-center gap-2">
            {kinds.map((ships) => (
              <Button
                key={String(ships)}
                size="small"
                variant="secondary"
                className={TOUCH}
                asChild
              >
                <Link
                  to={`/orders/${order.id}/fulfillment?requires_shipping=${ships}`}
                >
                  {t(
                    ships || kinds.length === 1
                      ? "orders.fulfillment.fulfillItems"
                      : "orders.fulfillment.fulfillUnshipped"
                  )}
                </Link>
              </Button>
            ))}
          </div>
        )}
      </div>

      {methods.map((method) => (
        <div key={method.id} className="px-6 py-4">
          <Text size="small" leading="compact" weight="plus">
            {method.name}
            {/* In words, not only in the icon's tooltip: a phone can't hover. */}
            {method.detail?.exchange_id
              ? ` (${t("orders.shipping.exchange")})`
              : method.detail?.claim_id
              ? ` (${t("orders.shipping.claim")})`
              : null}
            <ShippingInfoPopover shippingMethod={method} />
          </Text>
        </div>
      ))}

      {fulfillments.map((f) => (
        <Fulfillment
          key={f.id}
          index={live.indexOf(f)}
          total={live.length}
          fulfillment={f}
          order={order}
        />
      ))}

      {parts.map((Part, index) => (
        <Part key={index} data={order} />
      ))}
    </Container>
  )
}

/** Whether one shipment carries every item of its kind, in full. */
const carriesWholeOrder = (
  fulfillment: ExtendedOrderFulfillment,
  order: ExtendedOrder
) => {
  const shipped = new Map<string, number>()
  for (const item of fulfillment.items ?? []) {
    shipped.set(
      item.line_item_id!,
      (shipped.get(item.line_item_id!) ?? 0) + Number(item.quantity)
    )
  }
  return (
    order.items
      .filter(
        (item) => !!item.requires_shipping === !!fulfillment.requires_shipping
      )
      // An item an order edit removed stays with quantity 0: nothing to carry.
      .every((item) => (shipped.get(item.id) ?? 0) === Number(item.quantity))
  )
}

const LINK =
  "text-ui-fg-base underline decoration-ui-border-strong underline-offset-2 transition-fg hover:decoration-current"

const Fulfillment = ({
  fulfillment,
  order,
  index,
  total,
}: {
  fulfillment: ExtendedOrderFulfillment
  order: ExtendedOrder
  /** Its place among the live shipments; -1 when canceled. */
  index: number
  /** How many live shipments the order has. */
  total: number
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const navigate = useNavigate()
  const { getWidgets } = useExtension()
  const [PrintPart] = getWidgets(
    "order.shipment.print"
  ) as ComponentType<OrderShipmentPrintPartProps>[]

  const showLocation = !!fulfillment.location_id

  const isPickUpFulfillment =
    fulfillment.shipping_option?.service_zone?.fulfillment_set?.type ===
    FulfillmentSetType.Pickup

  const { stock_location, isError } = useStockLocation(
    fulfillment.location_id!,
    undefined,
    {
      enabled: showLocation,
    }
  )

  let statusText = fulfillment.requires_shipping
    ? isPickUpFulfillment
      ? t("orders.fulfillment.status.awaitingPickup")
      : t("orders.fulfillment.status.awaitingShipping")
    : t("orders.fulfillment.status.awaitingDelivery")
  let statusColor: "blue" | "green" | "red" = "blue"
  let statusTimestamp = fulfillment.created_at

  if (fulfillment.canceled_at) {
    statusText = t("orders.fulfillment.status.canceled")
    statusColor = "red"
    statusTimestamp = fulfillment.canceled_at
  } else if (fulfillment.delivered_at) {
    statusText = t("orders.fulfillment.status.delivered")
    statusColor = "green"
    statusTimestamp = fulfillment.delivered_at
  } else if (fulfillment.shipped_at) {
    statusText = t("orders.fulfillment.status.shipped")
    statusColor = "green"
    statusTimestamp = fulfillment.shipped_at
  }

  const { mutateAsync } = useCancelOrderFulfillment(order.id, fulfillment.id)
  const { mutateAsync: markAsDelivered } = useMarkOrderFulfillmentAsDelivered(
    order.id,
    fulfillment.id
  )

  const showShippingButton =
    !fulfillment.canceled_at &&
    !fulfillment.shipped_at &&
    !fulfillment.delivered_at &&
    fulfillment.requires_shipping &&
    !isPickUpFulfillment

  const showDeliveryButton =
    !fulfillment.canceled_at && !fulfillment.delivered_at

  const deliveredLabel = t(
    isPickUpFulfillment
      ? "orders.fulfillment.markAsPickedUp"
      : "orders.fulfillment.markAsDelivered"
  )

  const showCancelButton = showDeliveryButton && !fulfillment.shipped_at

  const [sendNotification, setSendNotification] = useState(
    !order.no_notification
  )
  const [showDeliveredPrompt, setShowDeliveredPrompt] = useState(false)

  const handleMarkAsDelivered = () => {
    setShowDeliveredPrompt(true)
  }

  const handleCancelDeliveredPrompt = () => {
    setShowDeliveredPrompt(false)
  }

  const handleConfirmDelivered = async () => {
    setShowDeliveredPrompt(false)
    await markAsDelivered(
      { no_notification: !sendNotification },
      {
        onSuccess: () => {
          toast.success(
            t(
              isPickUpFulfillment
                ? "orders.fulfillment.toast.fulfillmentPickedUp"
                : "orders.fulfillment.toast.fulfillmentDelivered"
            )
          )
        },
        onError: (e) => {
          toast.error(e.message)
        },
      }
    )
  }

  const handleCancel = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("orders.fulfillment.cancelWarning"),
      confirmText: t("orders.fulfillment.cancelAction"),
      cancelText: t("orders.actions.goBack"),
    })

    if (res) {
      await mutateAsync(undefined, {
        onSuccess: () => {
          toast.success(t("orders.fulfillment.toast.canceled"))
        },
        onError: (e) => {
          toast.error(e.message)
        },
      })
    }
  }

  const isValidUrl = (url?: string) => {
    if (!url || url.length === 0 || url === "#") {
      return false
    }
    try {
      const parsed = new URL(url)
      return parsed.protocol === "http:" || parsed.protocol === "https:"
    } catch {
      return false
    }
  }

  const listItems = total > 1 || !carriesWholeOrder(fulfillment, order)
  const numbered = total > 1 && index >= 0
  const canceled = !!fulfillment.canceled_at
  const labels = fulfillment.labels ?? []
  // A label with no number has no guía to say (its print button stays).
  const guides = labels.filter((label) => !!label.tracking_number)
  const printable = canceled ? [] : printableLabels(labels, __BACKEND_URL__)
  const printLinks = printable.map((label, i) => (
    <Button
      key={`${i}-${label.tracking_number}`}
      size="small"
      variant="secondary"
      className={TOUCH}
      asChild
    >
      <a href={label.label_url} target="_blank" rel="noopener noreferrer">
        {t("orders.shipping.printLabel")}
        {/* Several parcels: each button says which one it prints. */}
        {printable.length > 1 && ` ${label.tracking_number}`}
      </a>
    </Button>
  ))

  return (
    <div
      className="flex flex-col gap-y-3 px-6 py-4"
      data-testid={`shipment-${fulfillment.id}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5">
          <div className="text-ui-fg-subtle flex min-w-0 flex-col gap-y-1.5">
            {(numbered || (listItems && showLocation)) && (
              <Text size="small" leading="compact">
                {numbered && (
                  <span className="text-ui-fg-base font-medium">
                    {t("orders.shipping.shipmentOf", { n: index + 1, total })}
                  </span>
                )}
                {listItems && showLocation && (
                  <>
                    {numbered ? " · " : ""}
                    {t("orders.fulfillment.shippingFromLabel")}{" "}
                    {isError ? (
                      t("orders.fulfillment.locationUnavailable")
                    ) : stock_location ? (
                      <Link
                        to={`/settings/locations/${stock_location.id}`}
                        className={LINK}
                      >
                        {stock_location.name}
                      </Link>
                    ) : (
                      <Skeleton className="inline-block w-16" />
                    )}
                  </>
                )}
              </Text>
            )}
            {listItems && (
              <ul>
                {fulfillment.items.map((f_item) => (
                  <li key={f_item.line_item_id}>
                    <Text size="small" leading="compact">
                      {/* Pagly: the item copies the variant's title, so a one-version product shows its own. */}
                      {f_item.quantity}x{" "}
                      {getVariantTitle(
                        f_item.title,
                        order.items?.find((i) => i.id === f_item.line_item_id)
                          ?.product_title
                      )}
                    </Text>
                  </li>
                ))}
              </ul>
            )}
            {guides.map((label, i) => (
              <div
                key={`${i}-${label.tracking_number}`}
                className="flex items-center gap-x-1.5"
              >
                <Text size="small" leading="compact">
                  {t("orders.shipping.guide")}
                </Text>
                {!canceled && isValidUrl(label.tracking_url) ? (
                  <a
                    href={label.tracking_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={LINK}
                  >
                    <Text size="small" leading="compact" as="span">
                      {label.tracking_number}
                    </Text>
                  </a>
                ) : (
                  <Text
                    size="small"
                    leading="compact"
                    className={canceled ? "line-through" : "text-ui-fg-base"}
                  >
                    {label.tracking_number}
                  </Text>
                )}
                {!canceled && (
                  <Copy
                    content={label.tracking_number}
                    className="text-ui-fg-muted"
                  />
                )}
              </div>
            ))}
          </div>
          <Tooltip
            content={format(
              new Date(statusTimestamp),
              "dd MMM, yyyy, HH:mm:ss"
            )}
          >
            <StatusBadge color={statusColor} className="text-nowrap">
              {statusText}
            </StatusBadge>
          </Tooltip>
        </div>
        {/* Pagly: every button by its name, on a line of their own when there are many. On a phone they fill it. */}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 empty:hidden max-sm:w-full max-sm:[&>*]:grow">
          {showCancelButton && (
            <Button
              size="small"
              variant="secondary"
              className={TOUCH}
              onClick={handleCancel}
            >
              {t("orders.fulfillment.cancelAction")}
            </Button>
          )}
          {/* Pagly: a plugin part prints them all in the links' place. */}
          {PrintPart && !!printable.length ? (
            <PartBoundary fallback={printLinks}>
              <PrintPart
                order={order}
                fulfillment={fulfillment}
                labels={printable}
              />
            </PartBoundary>
          ) : (
            printLinks
          )}
          {showDeliveryButton && (
            <Button
              size="small"
              variant="secondary"
              className={TOUCH}
              onClick={handleMarkAsDelivered}
            >
              {deliveredLabel}
            </Button>
          )}
          {showShippingButton && (
            <Button
              size="small"
              className={TOUCH}
              onClick={() => navigate(`./${fulfillment.id}/create-shipment`)}
            >
              {t("orders.fulfillment.markAsShipped")}
            </Button>
          )}
        </div>
      </div>

      <Prompt open={showDeliveredPrompt} variant="confirmation">
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>{t("general.areYouSure")}</Prompt.Title>
            <Prompt.Description>
              {t("orders.fulfillment.markAsDeliveredWarning")}
            </Prompt.Description>
          </Prompt.Header>
          <div className="border-ui-border-base mt-6 flex items-center justify-between border-y border-dotted p-6">
            <Label
              htmlFor={`send-notification-${fulfillment.id}`}
              className="txt-compact-small text-ui-fg-subtle"
            >
              {t("orders.returns.sendNotification")}
            </Label>
            <Switch
              id={`send-notification-${fulfillment.id}`}
              dir="ltr"
              className="rtl:rotate-180"
              checked={sendNotification}
              onCheckedChange={setSendNotification}
            />
          </div>
          <Prompt.Footer>
            <Prompt.Cancel onClick={handleCancelDeliveredPrompt}>
              {t("orders.actions.goBack")}
            </Prompt.Cancel>
            <Prompt.Action onClick={handleConfirmDelivered}>
              {deliveredLabel}
            </Prompt.Action>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>
    </div>
  )
}
