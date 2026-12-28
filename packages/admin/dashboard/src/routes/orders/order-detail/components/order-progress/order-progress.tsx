import { Check } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Container, clx } from "@medusajs/ui"
import { Fragment, ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  isRefundedUnprepared,
  RefundedOrder,
} from "../../../../../lib/order-refunded"
import { OrderNextStep, StepEmbedded } from "../order-next-step"

export type ProgressStepId =
  | "placed"
  | "paid"
  | "preparing"
  | "shipped"
  | "delivered"

/**
 * Pagly: with no step under it the strip stands on the page, like Shopify's,
 * with no card behind it. The card stays while anything waits under it: the
 * page's own step, a plugin's step or an open change all render into the
 * next-step slot, and the slot is empty only when none does.
 */
const BARE = clx(
  "[&:not(:has(>[data-part=next-step]:not(:empty)))]:bg-transparent",
  "[&:not(:has(>[data-part=next-step]:not(:empty)))]:shadow-none",
  "[&:not(:has(>[data-part=next-step]:not(:empty)))]:rounded-none"
)

const PAID = new Set([
  "captured",
  "partially_captured",
  "partially_refunded",
  "refunded",
])
const PREPARED = new Set([
  "fulfilled",
  "partially_shipped",
  "shipped",
  "partially_delivered",
  "delivered",
])
const SHIPPED = new Set(["shipped", "partially_delivered", "delivered"])

/**
 * Pagly: where the order stands, as the Companion App's five steps. Each step
 * is done or not; the current one is the first that isn't. A canceled order
 * has none, and one whose money all went back before it was prepared waits
 * for no step.
 */
export const progressSteps = (
  order: Pick<
    HttpTypes.AdminOrder,
    "status" | "payment_status" | "fulfillment_status"
  > &
    RefundedOrder
): { id: ProgressStepId; done: boolean; current: boolean }[] | null => {
  if (order.status === "canceled") return null
  const done: Record<ProgressStepId, boolean> = {
    placed: true,
    paid: PAID.has(order.payment_status ?? ""),
    preparing: PREPARED.has(order.fulfillment_status ?? ""),
    shipped: SHIPPED.has(order.fulfillment_status ?? ""),
    delivered: order.fulfillment_status === "delivered",
  }
  const ids: ProgressStepId[] = ["placed", "paid", "preparing", "shipped", "delivered"]
  const current = isRefundedUnprepared(order)
    ? undefined
    : ids.find((id) => !done[id])
  return ids.map((id) => ({ id, done: done[id], current: id === current }))
}

export const OrderProgress = ({
  order,
  orderPreview,
  reversals,
}: {
  order: HttpTypes.AdminOrder
  orderPreview?: HttpTypes.AdminOrderPreview
  reversals?: ReactNode
}) => {
  const { t } = useTranslation()
  const steps = progressSteps(order)

  if (!steps) {
    return <OrderNextStep order={order} orderPreview={orderPreview} />
  }

  return (
    <Container
      className={clx("divide-y overflow-hidden p-0", BARE)}
      data-part="order-progress"
    >
      <ol className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-[15px] [[data-part=order-progress]:not(:has(>[data-part=next-step]:not(:empty)))>&]:px-0 [[data-part=order-progress]:not(:has(>[data-part=next-step]:not(:empty)))>&]:py-1">
        {steps.map((step, index) => (
          <Fragment key={step.id}>
            {index > 0 && (
              <li
                aria-hidden
                className={clx(
                  "hidden h-px min-w-6 flex-1 md:block",
                  steps[index - 1].done ? "bg-[#5371e9]" : "bg-[#acb1f1]"
                )}
              />
            )}
            <li
              aria-current={step.current ? "step" : undefined}
              className={clx(
                "txt-compact-small-plus flex items-center gap-x-2 whitespace-nowrap",
                step.done
                  ? "text-ui-fg-base"
                  : step.current
                  ? "text-[#5371e9]"
                  : "text-ui-fg-subtle"
              )}
            >
              <span
                aria-hidden
                className={clx(
                  "flex size-5 shrink-0 items-center justify-center rounded-full",
                  step.done
                    ? "bg-[#5371e9] text-white"
                    : step.current
                    ? "border-[1.5px] border-[#5371e9]"
                    : "border border-dashed border-[#acb1f1]"
                )}
              >
                {step.done && <Check className="size-3.5" />}
              </span>
              {t(`orders.progress.${step.id}`)}
              <span className="sr-only">
                {step.done
                  ? t("orders.progress.done")
                  : step.current
                  ? t("orders.progress.current")
                  : ""}
              </span>
            </li>
          </Fragment>
        ))}
      </ol>
      <div data-part="next-step" className="divide-y empty:hidden">
        <StepEmbedded.Provider value={true}>
          <OrderNextStep
            order={order}
            orderPreview={orderPreview}
            reversals={reversals}
          />
        </StepEmbedded.Provider>
      </div>
    </Container>
  )
}
