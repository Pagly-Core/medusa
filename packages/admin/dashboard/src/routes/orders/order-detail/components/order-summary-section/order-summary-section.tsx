import { ComponentType, ReactNode, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import {
  ArrowDownRightMini,
  ArrowPath,
  ArrowUturnLeft,
  DocumentText,
  ExclamationCircle,
  PencilSquare,
  ReceiptPercent,
  TriangleDownMini,
} from "@medusajs/icons"
import {
  AdminClaim,
  AdminExchange,
  AdminOrder,
  AdminOrderLineItem,
  AdminOrderPreview,
  AdminPlugin,
  AdminRegion,
  AdminReturn,
  AdminReturnItem,
  AdminReturnReason,
} from "@medusajs/types"
import {
  Badge,
  Button,
  clx,
  Container,
  Copy,
  Heading,
  StatusBadge,
  Text,
  Tooltip,
} from "@medusajs/ui"

import { AdminReservation } from "@medusajs/types/src/http"
import {
  Action,
  ActionMenu,
} from "../../../../../components/common/action-menu"
import { Thumbnail } from "../../../../../components/common/thumbnail"
import { useClaims } from "../../../../../hooks/api/claims"
import { useExchanges } from "../../../../../hooks/api/exchanges"
import { useOrderPreview } from "../../../../../hooks/api/orders"
import { useReservationItems } from "../../../../../hooks/api/reservations"
import { useReturns } from "../../../../../hooks/api/returns"
import { useDate } from "../../../../../hooks/use-date"
import { getTotalCreditLines } from "../../../../../lib/credit-line"
import { getOptionValues } from "../../../../../lib/default-names"
import { getReservationsLimitCount } from "../../../../../lib/orders"
import {
  getLocaleAmount,
  getSignedAmount,
  getStylizedAmount,
  isAmountLessThenRoundingError,
} from "../../../../../lib/money-amount-helpers"
import { OrderOwed, orderOwed } from "../../../../../lib/order-owed"
import { exchangeOnItsWay } from "../../../../../lib/exchange-on-its-way"
import { getTotalCaptured, getTotalPending } from "../../../../../lib/payment"
import { getLoyaltyPlugin } from "../../../../../lib/plugins"
import { useOrderOwed } from "../../../../../hooks/use-order-owed"
import { useUnitsKeptByClaims } from "../../../../../hooks/use-units-kept-by-claims"
import { getReturnableQuantity, getSentQuantity } from "../../../../../lib/rma"
import {
  getAdjustments,
  getCreditKind,
  getLoyaltyCredits,
  OTHER_CREDIT_LABEL,
} from "./credit-kinds"
import ReturnInfoPopover from "./return-info-popover"
import ShippingInfoPopover from "./shipping-info-popover"
import {
  discountLabelOf,
  OrderDiscountLabel,
  useOrderDiscountLabels,
} from "./use-order-discount-labels"
import { formatPercentage } from "../../../../../lib/percentage-helpers.ts"
import { useExtension } from "../../../../../providers/extension-provider"
import { getLineStates } from "./line-state"

type OrderSummarySectionProps = {
  order: AdminOrder
  plugins: AdminPlugin[]
  /** Pagly: a plugin says how the returns and exchanges stand; claims stay here. */
  reversalsShown?: boolean
}

export const OrderSummarySection = ({
  order,
  plugins,
  reversalsShown,
}: OrderSummarySectionProps) => {
  const { t } = useTranslation()

  const { reservations } = useReservationItems(
    {
      line_item_id: order?.items?.map((i) => i.id),
      limit: getReservationsLimitCount(order),
    },
    { enabled: Array.isArray(order?.items) }
  )

  const { order: orderPreview } = useOrderPreview(order.id!)

  /**
   * Show Allocation button only if there are unfulfilled items that don't have reservations
   */
  const showAllocateButton = useMemo(() => {
    if (!reservations) {
      return false
    }

    const reservationsMap = new Map(
      reservations.map((r) => [r.line_item_id, r.id])
    )

    for (const item of order.items) {
      // Inventory is managed
      if (item.variant?.manage_inventory) {
        // There are items that are unfulfilled
        if (item.quantity - item.detail.fulfilled_quantity > 0) {
          // Reservation for this item doesn't exist
          if (!reservationsMap.has(item.id)) {
            return true
          }
        }
      }
    }

    return false
  }, [order.items, reservations])

  // Pagly: until the plugin answers, core's amount isn't offered: it counts
  // the units still on their way.
  const { owed, isLoading: isOwedLoading } = useOrderOwed(order.id)
  const { now, coming } = isOwedLoading
    ? { now: 0, coming: 0 }
    : orderOwed(order, owed)

  const showRefund = !isAmountLessThenRoundingError(now, order.currency_code)

  return (
    <Container className="divide-y divide-dashed p-0">
      <Header order={order} orderPreview={orderPreview} />
      <ItemBreakdown
        order={order}
        reservations={reservations!}
        reversalsShown={reversalsShown}
      />
      <CostBreakdown order={order} plugins={plugins} />
      <Total order={order} now={now} coming={coming} />

      {(showAllocateButton || showRefund) && (
        <div className="bg-ui-bg-subtle flex items-center justify-end gap-x-2 rounded-b-xl px-4 py-4">
          {showAllocateButton && (
            <Button asChild variant="secondary" size="small">
              <Link to="allocate-items">
                {t("orders.allocateItems.action")}
              </Link>
            </Button>
          )}

          {showRefund && (
            <Button size="small" variant="secondary" asChild>
              <Link to={`/orders/${order.id}/refund`}>
                {t("orders.payment.refundAmount", {
                  amount: getStylizedAmount(now, order?.currency_code),
                })}
              </Link>
            </Button>
          )}
        </div>
      )}
    </Container>
  )
}

const Header = ({
  order,
  orderPreview,
}: {
  order: AdminOrder
  orderPreview?: AdminOrderPreview
}) => {
  const { t } = useTranslation()

  const { getWidgets } = useExtension()

  const unitsKept = useUnitsKeptByClaims(order.id)

  // is ture if there is no shipped items ATM
  const shouldDisableReturn = order.items.every(
    (i) => !(getReturnableQuantity(i, unitsKept[i.id]) > 0)
  )

  const isOrderEditActive = orderPreview?.order_change?.change_type === "edit"
  // State where creation of order edit was interrupted i.e. order edit is drafted but not confirmed
  const isOrderEditPending =
    orderPreview?.order_change?.change_type === "edit" &&
    orderPreview?.order_change?.status === "pending"

  // Pagly: a plugin's screen, in place of core's return form. A change left
  // half made doesn't turn it off: the screen says which, with a way out.
  const reversalOff =
    order.status === "canceled"
      ? t("orders.reversal.orderCanceled")
      : !order.items.some((item) => getSentQuantity(item))
      ? t("orders.reversal.nothingSent")
      : shouldDisableReturn
      ? t("orders.reversal.nothingLeft")
      : undefined
  const reversalAction: Action = {
    label: t("orders.reversal.create"),
    to: `/orders/${order.id}/reversal`,
    icon: <ArrowUturnLeft />,
    disabled: !!reversalOff,
    disabledHint: reversalOff,
  }

  return (
    <div className="flex items-center justify-between px-6 py-4">
      <Heading level="h2">{t("orders.products.title")}</Heading>
      <ActionMenu
        groups={[
          {
            actions: [
              {
                label: t(
                  isOrderEditPending
                    ? "orders.summary.editOrderContinue"
                    : "orders.summary.editOrder"
                ),
                to: `/orders/${order.id}/edits`,
                icon: <PencilSquare />,
                disabled:
                  order.status === "canceled" ||
                  (orderPreview?.order_change &&
                    orderPreview?.order_change?.change_type !== "edit") ||
                  (orderPreview?.order_change?.change_type === "edit" &&
                    orderPreview?.order_change?.status === "requested"),
              },
            ],
          },
          {
            actions: [
              getWidgets("order.reversal").length
                ? reversalAction
                : {
                    label: t("orders.returns.create"),
                    to: `/orders/${order.id}/returns`,
                    icon: <ArrowUturnLeft />,
                    disabled:
                      shouldDisableReturn ||
                      isOrderEditActive ||
                      !!orderPreview?.order_change?.exchange_id ||
                      !!orderPreview?.order_change?.claim_id,
                  },
              {
                label:
                  orderPreview?.order_change?.id &&
                  orderPreview?.order_change?.exchange_id
                    ? t("orders.exchanges.manage")
                    : t("orders.exchanges.create"),
                to: `/orders/${order.id}/exchanges`,
                icon: <ArrowPath />,
                disabled:
                  shouldDisableReturn ||
                  isOrderEditActive ||
                  (!!orderPreview?.order_change?.return_id &&
                    !orderPreview?.order_change?.exchange_id) ||
                  !!orderPreview?.order_change?.claim_id,
              },
              {
                label:
                  orderPreview?.order_change?.id &&
                  orderPreview?.order_change?.claim_id
                    ? t("orders.claims.manage")
                    : t("orders.claims.create"),
                to: `/orders/${order.id}/claims`,
                icon: <ExclamationCircle />,
                disabled:
                  shouldDisableReturn ||
                  isOrderEditActive ||
                  (!!orderPreview?.order_change?.return_id &&
                    !orderPreview?.order_change?.claim_id) ||
                  !!orderPreview?.order_change?.exchange_id,
              },
            ],
          },
        ]}
      />
    </div>
  )
}

const Item = ({
  order,
  item,
  currencyCode,
  reservation,
  returns,
  claims,
  exchanges,
  discountLabels,
}: {
  order: AdminOrder
  item: AdminOrderLineItem
  currencyCode: string
  reservation?: AdminReservation
  returns: AdminReturn[]
  claims: AdminClaim[]
  exchanges: AdminExchange[]
  discountLabels?: OrderDiscountLabel[]
}) => {
  const { t } = useTranslation()

  const isInventoryManaged = item.variant?.manage_inventory
  const hasInventoryKit =
    isInventoryManaged &&
    ((item.variant?.inventory_items?.length || 0) > 1 ||
      item.variant?.inventory_items?.some(
        (i) => (i.required_quantity ?? 1) !== 1
      ))
  const hasUnfulfilledItems = item.quantity - item.detail.fulfilled_quantity > 0

  // Pagly: each discount by its name (offer, bank, campaign), once, falling back to its code.
  const appliedPromoCodes = Array.from(
    new Set(
      (item.adjustments || [])
        .map((a) => a.code)
        .filter((code): code is string => !!code)
        .map((code) => discountLabelOf(discountLabels, code))
    )
  )

  return (
    <>
      <div
        key={item.id}
        className="text-ui-fg-subtle grid grid-cols-2 items-center gap-x-4 px-6 py-4"
      >
        <div className=" flex justify-between gap-x-2 ">
          <div className=" group flex items-start gap-x-4">
            {/* Pagly: a long state never squeezes the photo. */}
            <div className="shrink-0">
              <Thumbnail src={item.thumbnail} />
            </div>
            <div>
              <Text size="small" leading="compact" className="text-ui-fg-base">
                {item.title}
              </Text>

              {item.variant_sku && (
                <div className="flex items-center gap-x-1">
                  <Text size="small">{item.variant_sku}</Text>
                  <Copy
                    content={item.variant_sku}
                    className="text-ui-fg-muted hidden group-hover:block"
                  />
                </div>
              )}
              <Text size="small">
                {/* Pagly: no "Default option value" for a one-version product. */}
                {getOptionValues(item.variant?.options).join(" · ")}
              </Text>
              <LineExtras item={item} order={order} />
            </div>
          </div>
          {appliedPromoCodes.length > 0 && (
            <Tooltip
              content={
                <span className="text-pretty">
                  {appliedPromoCodes.map((code) => (
                    <div key={code}>{code}</div>
                  ))}
                </span>
              }
            >
              <ReceiptPercent
                data-testid="order-item-discounts"
                aria-label={appliedPromoCodes.join(", ")}
                className="text-ui-fg-subtle flex-shrink self-center "
              />
            </Tooltip>
          )}
        </div>

        <div className="grid grid-cols-3 items-center gap-x-4">
          <div className="flex items-center justify-end gap-x-4">
            <Text size="small">
              {getLocaleAmount(item.unit_price, currencyCode)}
            </Text>
          </div>

          <div className="flex items-center gap-x-2">
            <div className="w-fit min-w-[27px]">
              <Text size="small">
                <span className="tabular-nums">{item.quantity}</span>x
              </Text>
            </div>

            <div className="overflow-visible">
              {isInventoryManaged && hasUnfulfilledItems && (
                <StatusBadge
                  color={reservation ? "green" : "orange"}
                  className="text-nowrap"
                >
                  {reservation
                    ? t("orders.reservations.allocatedLabel")
                    : t("orders.reservations.notAllocatedLabel")}
                </StatusBadge>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end">
            <Text size="small" className="pt-[1px]">
              {/* Pagly: on the same footing as the unit price beside it: IVA
                  included when prices include it (F29-75). */}
              {getLocaleAmount(
                (item.is_tax_inclusive ? item.original_total : item.subtotal) || 0,
                currencyCode
              )}
            </Text>
          </div>
        </div>
      </div>

      {hasInventoryKit && <InventoryKitBreakdown item={item} />}

      {returns.map((r) => (
        <ReturnBreakdown key={r.id} orderReturn={r} itemId={item.id} />
      ))}

      {claims.map((claim) => (
        <ClaimBreakdown key={claim.id} claim={claim} itemId={item.id} />
      ))}

      {exchanges.map((exchange) => (
        <ExchangeBreakdown
          key={exchange.id}
          exchange={exchange}
          itemId={item.id}
        />
      ))}
    </>
  )
}

type ExtendedReturn = Omit<AdminReturn, "items"> & {
  items: (AdminReturnItem & {
    reason?: AdminReturnReason
  })[]
}

/** Pagly: one read for the products' list and the totals. Without a limit it answers 15, the oldest. */
const everyReturnOf = (orderId: string) => ({
  order_id: orderId,
  fields: "*items,*items.reason",
  limit: 100,
})

const ItemBreakdown = ({
  order,
  reservations,
  reversalsShown,
}: {
  order: AdminOrder
  reservations?: AdminReservation[]
  reversalsShown?: boolean
}) => {
  const { claims = [] } = useClaims({
    order_id: order.id,
    fields: "*additional_items",
  })

  const { exchanges = [] } = useExchanges({
    order_id: order.id,
    fields: "*additional_items",
  })

  const { returns = [] } = useReturns(everyReturnOf(order.id)) as {
    returns: ExtendedReturn[] | undefined
  }

  const reservationsMap = useMemo(
    () => new Map((reservations || []).map((r) => [r.line_item_id, r])),
    [reservations]
  )

  const discountLabels = useOrderDiscountLabels(order.id)

  return (
    <div>
      {order.items?.map((item) => {
        const reservation = reservationsMap.get(item.id)

        return (
          <Item
            key={item.id}
            order={order}
            item={item}
            currencyCode={order.currency_code}
            reservation={reservation}
            returns={
              reversalsShown ? returns.filter((r) => r.claim_id) : returns
            }
            exchanges={reversalsShown ? [] : exchanges}
            claims={claims}
            discountLabels={discountLabels}
          />
        )
      })}
    </div>
  )
}

const Cost = ({
  label,
  value,
  secondaryValue,
  tooltip,
}: {
  label: ReactNode
  value: string | number
  secondaryValue?: string
  tooltip?: ReactNode
}) => (
  <div className="grid grid-cols-3 items-center">
    <Text size="small" leading="compact">
      {label} {tooltip}
    </Text>
    <div className="text-right">
      <Text size="small" leading="compact">
        {secondaryValue}
      </Text>
    </div>
    <div className="text-right">
      <Text size="small" leading="compact">
        {value}
      </Text>
    </div>
  </div>
)

/**
 * What a plugin part in `order.details.discount` receives: the order and one
 * of its named discounts. It goes before the discount's name (a bank's logo
 * before "Itaú 20%"), or renders nothing for a discount that is not its own.
 */
type DiscountPartProps = { data: AdminOrder; discount: OrderDiscountLabel }

// Pagly: the money in the order it is read: subtotal, each discount by name,
// shipping, taxes (before the total when prices don't include them), saldo and
// gift cards, the total, then taxes included. One block instead of a total
// before discounts and another after them.
const CostBreakdown = ({
  order,
  plugins,
}: {
  order: AdminOrder & { region?: AdminRegion | null }
  plugins: AdminPlugin[]
}) => {
  const { t } = useTranslation()
  const [isTaxOpen, setIsTaxOpen] = useState(false)
  const [isShippingOpen, setIsShippingOpen] = useState(false)
  const [isCreditLinesOpen, setIsCreditLinesOpen] = useState(false)

  // Pagly: gift cards and store credit in their own row; whatever else changed the total, each under its name.
  const creditLines = getLoyaltyCredits(order)
  const adjustments = getAdjustments(order)
  const loyaltyPlugin = getLoyaltyPlugin(plugins)
  const discountLabels = useOrderDiscountLabels(order.id)
  const { returns = [], count = 0 } = useReturns(everyReturnOf(order.id))
  // Nothing rather than a part of it.
  const exchanged = exchangeOnItsWay(
    order,
    count > returns.length ? [] : returns
  )
  const { getWidgets } = useExtension()
  const discountParts = getWidgets(
    "order.details.discount" as any
  ) as ComponentType<DiscountPartProps>[]

  // Included only when every line and every shipping method includes them.
  const taxIncluded =
    order.items.length > 0 &&
    order.items.every((item) => item.is_tax_inclusive) &&
    (order.shipping_methods ?? []).every((sm) => sm.is_tax_inclusive)

  // Pagly (F29-75): with prices including IVA, each tax line reads the IVA
  // inside the discounted amount (`total`, as the core totals stamp it), so the
  // codes add up to the order's tax_total. Otherwise the IVA before discounts.
  const taxLineAmount = (line: { subtotal?: unknown; total?: unknown }) =>
    Number((taxIncluded ? line.total : line.subtotal) || 0)

  const taxCodes = useMemo(() => {
    const taxCodeMap: { [key: string]: { total: number; rate: number } } = {}

    order.items.forEach((item) => {
      item.tax_lines?.forEach((line) => {
        const currTotal = taxLineAmount(line)
        const prevTotal = taxCodeMap[line.code]?.total || 0
        taxCodeMap[line.code] = {
          total: prevTotal + currTotal,
          rate: line.rate,
        }
      })
    })

    order.shipping_methods.forEach((sm) => {
      sm.tax_lines?.forEach((line) => {
        const currTotal = taxLineAmount(line)
        const prevTotal = taxCodeMap[line.code]?.total || 0
        taxCodeMap[line.code] = {
          total: prevTotal + currTotal,
          rate: line.rate,
        }
      })
    })

    return taxCodeMap
  }, [order, taxIncluded])

  const discounts = useMemo(() => {
    const discounts: { type: "item" | "shipping"; total: number; codes: string[] }[] = []

    if (order.item_discount_total) {
      discounts.push({
        type: "item",
        total: order.item_discount_total,
        codes: Array.from(
          new Set(
            order.items
              .flatMap((item) => item.adjustments || [])
              .map((adjustment) => adjustment.code!)
          )
        ).sort(),
      })
    }

    if (order.shipping_discount_total) {
      discounts.push({
        type: "shipping",
        total: order.shipping_discount_total,
        codes: Array.from(
          new Set(
            order.shipping_methods
              .flatMap((shippingMethod) => shippingMethod.adjustments || [])
              .map((adjustment) => adjustment.code!)
          )
        ).sort(),
      })
    }

    return discounts
  }, [order])

  // Pagly: a named discount on shipping alone says so, as upstream's "Shipping (CODE)" row did.
  const shippingOnlyCodes = useMemo(() => {
    const itemCodes = new Set(
      order.items.flatMap((item) => item.adjustments || []).map((a) => a.code)
    )
    return new Set(
      order.shipping_methods
        .flatMap((shippingMethod) => shippingMethod.adjustments || [])
        .map((a) => a.code)
        .filter((code) => !itemCodes.has(code))
    )
  }, [order])

  const hasTaxes = !!Object.keys(taxCodes).length
  const showTaxes = !!order.original_tax_total
  const hasCreditLines = creditLines.length > 0
  // Pagly (F29-75): with prices including IVA, subtotal and shipping include
  // it too, as each line's amount does, before discounts (the discount row
  // takes those off with their IVA). Otherwise they leave tax out, and the
  // tax row adds it before the total.
  const itemsAmount = taxIncluded ? order.original_item_total : order.item_subtotal
  const shippingAmount = taxIncluded
    ? order.original_shipping_total
    : order.shipping_subtotal

  const taxRow = (
    <>
      <div className="flex justify-between">
        <div
          onClick={() => hasTaxes && setIsTaxOpen((o) => !o)}
          className={clx("flex items-center gap-1", {
            "cursor-pointer": hasTaxes,
            "text-ui-fg-muted": taxIncluded,
          })}
        >
          <span className="txt-small select-none">
            {t(taxIncluded ? "orders.summary.taxIncluded" : "orders.summary.tax")}
          </span>
          {hasTaxes && (
            <TriangleDownMini
              style={{
                transform: `rotate(${isTaxOpen ? 0 : -90}deg)`,
              }}
            />
          )}
        </div>
        <div className="text-right">
          <Text
            size="small"
            leading="compact"
            className={clx("tabular-nums", { "text-ui-fg-muted": taxIncluded })}
          >
            {/* Pagly (F29-75): included IVA is what the discounted total carries. */}
            {getLocaleAmount(
              taxIncluded ? order.tax_total : order.original_tax_total,
              order.currency_code
            )}
          </Text>
        </div>
      </div>

      {isTaxOpen && (
        <div className="flex flex-col gap-1 pl-5">
          {Object.entries(taxCodes).map(([code, { total, rate }]) => {
            return (
              <div
                key={code}
                className="flex items-center justify-between gap-x-2"
              >
                <div className="flex gap-1">
                  <span className="txt-small">{code}</span>
                  <span className="txt-small">
                    ({formatPercentage(rate)})
                  </span>
                </div>
                <div className="relative flex-1">
                  <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                </div>

                <span className="txt-small text-ui-fg-muted">
                  {getLocaleAmount(total, order.currency_code)}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </>
  )

  return (
    <div className="text-ui-fg-subtle flex flex-col gap-y-2 px-6 py-4">
      <Cost
        label={t("orders.summary.subtotal")}
        value={getLocaleAmount(itemsAmount, order.currency_code)}
      />

      {!!order.discount_total && (
        <Cost
          label={t("orders.summary.discount")}
          value={`−${getLocaleAmount(order.discount_total, order.currency_code)}`}
        />
      )}

      {/* Pagly: one row per discount, by its name, once the plugin names them; always open. */}
      {discountLabels?.length ? (
        <div className="flex flex-col gap-1 pl-5">
          {discountLabels.map((discount, index) => (
            <div
              key={`${discount.code ?? discount.label}-${index}`}
              data-testid="order-discount-row"
              className="flex items-center justify-between gap-x-2"
            >
              <div className="flex items-center gap-1">
                {discountParts.map((Part, partIndex) => (
                  <Part key={partIndex} data={order} discount={discount} />
                ))}
                <span className="txt-small">{discount.label}</span>
                {discount.code && shippingOnlyCodes.has(discount.code) && (
                  <span className="txt-small">({t("fields.shipping")})</span>
                )}
              </div>
              <div className="relative flex-1">
                <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
              </div>
              <span className="txt-small text-ui-fg-muted">
                −{getLocaleAmount(discount.amount, order.currency_code)}
              </span>
            </div>
          ))}
        </div>
      ) : discounts.length ? (
        <div className="flex flex-col gap-1 pl-5">
          {discounts.map(({ type, total, codes }) => (
            <div key={type} className="flex items-center justify-between gap-x-2">
              <div className="flex gap-1">
                <span className="txt-small">{t(`fields.${type}`)}</span>
                <span className="txt-small">({codes.join(", ")})</span>
              </div>
              <div className="relative flex-1">
                <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
              </div>
              <span className="txt-small text-ui-fg-muted">
                −{getLocaleAmount(total, order.currency_code)}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <Cost
        label={
          <div
            onClick={() => setIsShippingOpen((o) => !o)}
            className="flex cursor-pointer items-center gap-1"
          >
            <span>{t("orders.summary.shipping")}</span>
            <TriangleDownMini
              style={{
                transform: `rotate(${isShippingOpen ? 0 : -90}deg)`,
              }}
            />
          </div>
        }
        value={getLocaleAmount(shippingAmount, order.currency_code)}
      />

      {isShippingOpen && (
        <div className="flex flex-col gap-1 pl-5">
          {(order.shipping_methods || [])
            .sort((m1, m2) =>
              (m1.created_at as string).localeCompare(m2.created_at as string)
            )
            .map((sm, i) => {
              return (
                <div
                  key={sm.id}
                  className="flex items-center justify-between gap-x-2"
                >
                  <div>
                    <span className="txt-small">
                      {sm.name}
                      {sm.detail?.return_id &&
                        ` (${t("fields.returnShipping")})`}{" "}
                      <ShippingInfoPopover key={i} shippingMethod={sm} />
                    </span>
                  </div>
                  <div className="relative flex-1">
                    <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                  </div>
                  <span className="txt-small text-ui-fg-muted">
                    {getLocaleAmount(
                      taxIncluded ? sm.original_total : sm.subtotal,
                      order.currency_code
                    )}
                  </span>
                </div>
              )
            })}
        </div>
      )}

      {showTaxes && !taxIncluded && taxRow}

      {hasCreditLines && (
        <>
          <Cost
            label={
              <div
                onClick={() => setIsCreditLinesOpen((o) => !o)}
                className="flex cursor-pointer items-center gap-1"
              >
                <span>
                  {loyaltyPlugin
                    ? t("orders.giftCardsStoreCreditLines")
                    : t("orders.creditLines.title")}
                </span>
                <TriangleDownMini
                  style={{
                    transform: `rotate(${isCreditLinesOpen ? 0 : -90}deg)`,
                  }}
                />
              </div>
            }
            value={getSignedAmount(
              -getTotalCreditLines(creditLines),
              order.currency_code
            )}
          />

          {isCreditLinesOpen && (
            <div className="flex flex-col gap-1 pl-5">
              {creditLines.map((creditLine) => {
                // Pagly: named by its kind ("Gift card •••• 7KQ2", "Store credit") instead of its ID and reference.
                const kind = getCreditKind(creditLine.reference)
                const detail = kind?.detail?.(creditLine)

                return (
                  <div
                    key={creditLine.id}
                    data-testid="order-credit-line-row"
                    className="flex items-center justify-between gap-x-2"
                  >
                    <div className="flex items-center gap-x-1">
                      <Text
                        size="small"
                        leading="compact"
                        className="txt-small text-ui-fg-subtle"
                      >
                        {t((kind?.labelKey ?? OTHER_CREDIT_LABEL) as any)}
                      </Text>
                      {detail && (
                        <Text
                          size="small"
                          leading="compact"
                          className="txt-small text-ui-fg-muted font-mono"
                        >
                          {detail}
                        </Text>
                      )}
                    </div>
                    <div className="relative flex-1">
                      <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                    </div>
                    <span className="txt-small text-ui-fg-muted">
                      {getSignedAmount(
                        -(creditLine.amount as number),
                        order.currency_code
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {adjustments.map(({ labelKey, amount }) => (
        <div
          key={labelKey}
          data-testid="order-adjustment-row"
          className="flex items-center justify-between gap-x-2"
        >
          <Text size="small" leading="compact">
            {t(labelKey as any)}
          </Text>
          <Text size="small" leading="compact" className="shrink-0">
            {getSignedAmount(amount, order.currency_code)}
          </Text>
        </div>
      ))}

      <div className="flex items-center justify-between pt-1">
        <Text
          className="text-ui-fg-base"
          size="small"
          leading="compact"
          weight="plus"
        >
          {t("orders.summary.total")}
        </Text>
        <Text
          className="text-ui-fg-base tabular-nums"
          size="small"
          leading="compact"
          weight="plus"
        >
          {getLocaleAmount(order.total, order.currency_code)}
        </Text>
      </div>

      {showTaxes && taxIncluded && taxRow}

      {/* Pagly: the total counts both products until the exchanged one is back. */}
      {!isAmountLessThenRoundingError(
        exchanged.amount,
        order.currency_code
      ) && (
        <div className="flex items-center justify-between gap-x-4">
          <Text size="small" leading="compact">
            {t("orders.summary.exchanged", { count: exchanged.count })}
          </Text>
          <Text
            size="small"
            leading="compact"
            className="shrink-0 tabular-nums"
          >
            {getSignedAmount(-exchanged.amount, order.currency_code)}
          </Text>
        </div>
      )}
    </div>
  )
}

const InventoryKitBreakdown = ({ item }: { item: AdminOrderLineItem }) => {
  const { t } = useTranslation()

  const [isOpen, setIsOpen] = useState(false)

  const inventory = item.variant?.inventory_items || []

  return (
    <>
      <div
        onClick={() => setIsOpen((o) => !o)}
        className="flex cursor-pointer items-center gap-2 border-t border-dashed px-6 py-4"
      >
        <TriangleDownMini
          style={{
            transform: `rotate(${isOpen ? 0 : -90}deg)`,
          }}
        />
        <span className="text-ui-fg-muted txt-small select-none">
          {t("orders.summary.inventoryKit", { count: inventory.length })}
        </span>
      </div>
      {isOpen && (
        <div className="flex flex-col gap-1 px-6 pb-4">
          {inventory.map((i) => {
            return (
              <div
                key={i.inventory?.id}
                className="flex items-center justify-between gap-x-2"
              >
                <div>
                  <span className="txt-small text-ui-fg-subtle font-medium">
                    {i.inventory?.title}

                    {i.inventory?.sku && (
                      <span className="text-ui-fg-subtle font-normal">
                        {" "}
                        ⋅ {i.inventory?.sku}
                      </span>
                    )}
                  </span>
                </div>
                <div className="relative flex-1">
                  <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                </div>
                <span className="txt-small text-ui-fg-muted">
                  {i.required_quantity}x
                </span>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

const ReturnBreakdownWithDamages = ({
  orderReturn,
  itemId,
}: {
  orderReturn: ExtendedReturn
  itemId: string
}) => {
  const { t } = useTranslation()

  const item = orderReturn?.items?.find((ri) => ri.item_id === itemId)
  const damagedQuantity = item?.damaged_quantity || 0

  return (
    item && (
      <div
        key={orderReturn.id}
        className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-t-2 border-dotted px-6 py-4"
      >
        <div className="flex items-center gap-2">
          <ArrowDownRightMini className="text-ui-fg-muted" />
          <Text size="small">
            {t(`orders.returns.damagedItemsReturned`, {
              quantity: damagedQuantity,
            })}
          </Text>

          {item?.note && (
            <Tooltip content={item.note}>
              <DocumentText className="text-ui-tag-neutral-icon ml-1 inline" />
            </Tooltip>
          )}

          {item?.reason && (
            <Badge
              size="2xsmall"
              className="cursor-default select-none capitalize"
              rounded="full"
            >
              {item?.reason?.label}
            </Badge>
          )}
        </div>

        <Text size="small" leading="compact" className="text-ui-fg-muted">
          {t(`orders.returns.damagedItemReceived`)}

          <span className="ml-2">
            <ReturnInfoPopover orderReturn={orderReturn} />
          </span>
        </Text>
      </div>
    )
  )
}

const ReturnBreakdown = ({
  orderReturn,
  itemId,
}: {
  orderReturn: ExtendedReturn
  itemId: string
}) => {
  const { t } = useTranslation()
  const { getRelativeDate } = useDate()

  if (
    !["requested", "received", "partially_received"].includes(
      orderReturn.status || ""
    )
  ) {
    return null
  }

  const isRequested = orderReturn.status === "requested"
  const item = orderReturn?.items?.find((ri) => ri.item_id === itemId)
  const damagedQuantity = item?.damaged_quantity || 0

  return (
    item && (
      <>
        {damagedQuantity > 0 && (
          <ReturnBreakdownWithDamages
            orderReturn={orderReturn}
            itemId={itemId}
          />
        )}
        <div
          key={item.id}
          className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-t-2 border-dotted px-6 py-4"
        >
          <div className="flex items-center gap-2">
            <ArrowDownRightMini className="text-ui-fg-muted" />
            <Text size="small">
              {t(
                `orders.returns.${
                  isRequested ? "returnRequestedInfo" : "returnReceivedInfo"
                }`,
                {
                  requestedItemsCount:
                    item?.[isRequested ? "quantity" : "received_quantity"],
                }
              )}
            </Text>

            {item?.note && (
              <Tooltip content={item.note}>
                <DocumentText className="text-ui-tag-neutral-icon ml-1 inline" />
              </Tooltip>
            )}

            {item?.reason && (
              <Badge
                size="2xsmall"
                className="cursor-default select-none capitalize"
                rounded="full"
              >
                {item?.reason?.label}
              </Badge>
            )}
          </div>

          {orderReturn && isRequested && (
            <Text size="small" leading="compact" className="text-ui-fg-muted">
              {getRelativeDate(orderReturn.created_at)}
              <span className="ml-2">
                <ReturnInfoPopover orderReturn={orderReturn} />
              </span>
            </Text>
          )}

          {orderReturn && !isRequested && (
            <Text size="small" leading="compact" className="text-ui-fg-muted">
              {t(`orders.returns.itemReceived`)}

              <span className="ml-2">
                <ReturnInfoPopover orderReturn={orderReturn} />
              </span>
            </Text>
          )}
        </div>
      </>
    )
  )
}

const ClaimBreakdown = ({
  claim,
  itemId,
}: {
  claim: AdminClaim
  itemId: string
}) => {
  const { t } = useTranslation()
  const { getRelativeDate } = useDate()
  const items = claim.additional_items.filter(
    (item) => item.item?.id === itemId
  )

  return (
    !!items.length && (
      <div
        key={claim.id}
        className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-b-2 border-t-2 border-dotted px-6 py-4"
      >
        <div className="flex items-center gap-2">
          <ArrowDownRightMini className="text-ui-fg-muted" />

          <Text size="small">
            {t(`orders.claims.outboundItemAdded`, {
              itemsCount: items.reduce(
                (acc, item) => (acc = acc + item.quantity),
                0
              ),
            })}
          </Text>
        </div>

        <Text size="small" leading="compact" className="text-ui-fg-muted">
          {getRelativeDate(claim.created_at)}
        </Text>
      </div>
    )
  )
}

const ExchangeBreakdown = ({
  exchange,
  itemId,
}: {
  exchange: AdminExchange
  itemId: string
}) => {
  const { t } = useTranslation()
  const { getRelativeDate } = useDate()
  const items = exchange.additional_items.filter(
    (item) => item?.item?.id === itemId
  )

  return (
    !!items.length && (
      <div
        key={exchange.id}
        className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-b-2 border-t-2 border-dotted px-6 py-4"
      >
        <div className="flex items-center gap-2">
          <ArrowDownRightMini className="text-ui-fg-muted" />
          <Text size="small">
            {t(`orders.exchanges.outboundItemAdded`, {
              itemsCount: items.reduce(
                (acc, item) => (acc = acc + item.quantity),
                0
              ),
            })}
          </Text>
        </div>

        <Text size="small" leading="compact" className="text-ui-fg-muted">
          {getRelativeDate(exchange.created_at)}
        </Text>
      </div>
    )
  )
}

const Total = ({ order, now, coming }: { order: AdminOrder } & OrderOwed) => {
  const { t } = useTranslation()
  // Pagly: what the customer owes, or else what the store owes them now.
  const pending = Math.max(order.summary?.pending_difference || 0, 0) || -now
  const showComing = !isAmountLessThenRoundingError(coming, order.currency_code)
  const { returns = [] } = useReturns(
    {
      status: ["requested", "partially_received"],
      order_id: order.id,
      fields: "+received_at",
    },
    { enabled: showComing }
  )
  const onTheirWay = returns.filter((r) => !r.canceled_at).length
  const showPending = !isAmountLessThenRoundingError(
    pending,
    order.currency_code
  )
  // Pagly: what gift cards and store credit paid, not what returns put right.
  const credits = getTotalCreditLines(
    getLoyaltyCredits(order)
  )
  // Authorized but not captured yet: the payment card's old "Total pending".
  const toCapture =
    order.status === "canceled"
      ? 0
      : getTotalPending(order.payment_collections || [])

  return (
    <div className="text-ui-fg-subtle flex flex-col gap-y-2 px-6 py-4">
      <div className="flex items-center justify-between">
        <Text size="small" leading="compact">
          {t("orders.summary.paid")}
        </Text>
        <Text size="small" leading="compact" className="tabular-nums">
          {getLocaleAmount(
            getTotalCaptured(order.payment_collections || []),
            order.currency_code
          )}
        </Text>
      </div>

      {credits > 0 && (
        <div className="flex items-center justify-between">
          <Text size="small" leading="compact">
            {t("fields.creditTotal")}
          </Text>
          <Text size="small" leading="compact" className="tabular-nums">
            {getLocaleAmount(credits, order.currency_code)}
          </Text>
        </div>
      )}

      {toCapture > 0 && (
        <div className="flex items-center justify-between">
          <Text size="small" leading="compact">
            {t("orders.summary.toCapture")}
          </Text>
          <Text size="small" leading="compact" className="tabular-nums">
            {getLocaleAmount(toCapture, order.currency_code)}
          </Text>
        </div>
      )}

      {showPending && (
        <div className="flex items-center justify-between">
          <Text
            className="text-ui-fg-base"
            size="small"
            leading="compact"
            weight="plus"
          >
            {t("orders.summary.pending")}
          </Text>
          <Text
            className="text-ui-fg-base tabular-nums"
            size="small"
            leading="compact"
            weight="plus"
          >
            {getStylizedAmount(pending, order.currency_code)}
          </Text>
        </div>
      )}

      {showComing && (
        <div className="flex items-center justify-between gap-x-4">
          <Text size="small" leading="compact">
            {t("orders.summary.coming", { count: Math.max(onTheirWay, 1) })}
          </Text>
          <Text size="small" leading="compact" className="tabular-nums">
            {getLocaleAmount(coming, order.currency_code)}
          </Text>
        </div>
      )}
    </div>
  )
}

const LINE_STATE_DOT = {
  orange: "bg-ui-tag-orange-icon",
  blue: "bg-ui-tag-blue-icon",
  green: "bg-ui-tag-green-icon",
  grey: "bg-ui-tag-neutral-icon",
} as const

/** What a plugin part in `order.details.line` receives. */
type LinePartProps = {
  data: AdminOrder
  item: AdminOrderLineItem
}

/**
 * Pagly: under each line, where it stands and the plugin parts that belong
 * to it (personalization, preorder date, gift card code, review), so the page
 * lists each product once.
 */
const LineExtras = ({
  item,
  order,
}: {
  item: AdminOrderLineItem
  order: AdminOrder
}) => {
  const { t } = useTranslation()
  const { getWidgets } = useExtension()
  const parts = getWidgets("order.details.line" as any) as ComponentType<LinePartProps>[]
  const states = getLineStates(item, order)

  if (!states.length && !parts.length) {
    return null
  }

  return (
    <div className="text-ui-fg-subtle mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1">
      {states.map((state) => (
        <span
          key={state.key}
          className="txt-compact-small inline-flex items-center gap-x-1.5"
        >
          <span
            aria-hidden
            className={clx("size-1.5 shrink-0 rounded-[2px]", LINE_STATE_DOT[state.color])}
          />
          {t(state.key as any, state.values as any) as string}
        </span>
      ))}
      {parts.map((Part, index) => (
        <Part key={index} data={order} item={item} />
      ))}
    </div>
  )
}
