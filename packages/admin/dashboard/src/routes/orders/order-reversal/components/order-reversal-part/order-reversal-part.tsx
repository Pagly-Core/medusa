import { Button, Text } from "@medusajs/ui"
import { ComponentType, useCallback, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import {
  RouteFocusModal,
  RouteModalGuard,
  useRouteModal,
} from "../../../../../components/modals"
import { useLeft } from "../../../../../components/modals/hooks/use-left"
import { useStateAwareTo } from "../../../../../components/modals/hooks/use-state-aware-to"
import { PartBoundary } from "../../../../../components/utilities/part-boundary"
import { refreshReversedOrder } from "../../../../../hooks/api/returns"
import type { OrderReversalPartProps } from "../../../../../lib/order-parts"
import { PreparationFrame } from "../../../order-create-fulfillment/components/preparation-frame"

type Props = Pick<
  OrderReversalPartProps,
  "order" | "requestId" | "reversalId"
> & {
  Part: ComponentType<OrderReversalPartProps>
}

/**
 * Pagly: a plugin part (`order.reversal`) in its modal. It gives the part what
 * core's forms take from the modal around them.
 */
export const OrderReversalPart = ({
  Part,
  order,
  requestId,
  reversalId,
}: Props) => {
  const { handleSuccess } = useRouteModal()
  const navigate = useNavigate()
  const to = useStateAwareTo("..") as string
  // Read as the page is left, so "saved, now close" in one go never asks.
  const unsaved = useRef(false)
  const setUnsaved = useCallback((value: boolean) => {
    unsaved.current = value
  }, [])

  // However it is left (the X and Escape too), something may be saved.
  const refreshed = useRef(false)
  useEffect(
    () => () => {
      if (!refreshed.current) {
        refreshReversedOrder(order.id)
      }
    },
    [order.id]
  )

  // A refund can take a while: whoever left meanwhile isn't moved.
  const left = useLeft()
  const close = () => {
    if (!left.current) {
      navigate(to, { replace: true })
    }
  }
  const done = () => {
    refreshed.current = true
    refreshReversedOrder(order.id)
    if (!left.current) {
      handleSuccess(`/orders/${order.id}`)
    }
  }

  return (
    <RouteModalGuard isDirty={() => unsaved.current}>
      <PreparationFrame>
        <PartBoundary
          onError={() => setUnsaved(false)}
          fallback={<BrokenPart orderId={order.id} />}
          loading={<RouteFocusModal.Header />}
        >
          <Part
            order={order}
            requestId={requestId}
            reversalId={reversalId}
            close={close}
            done={done}
            setUnsaved={setUnsaved}
          />
        </PartBoundary>
      </PreparationFrame>
    </RouteModalGuard>
  )
}

/** Core's return form only when asked for: opening it starts a return. */
const BrokenPart = ({ orderId }: { orderId: string }) => {
  const { t } = useTranslation()

  return (
    <>
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="flex flex-col items-center justify-center gap-y-4">
        <RouteFocusModal.Title asChild>
          <Text size="small" leading="compact" weight="plus">
            {t("errorBoundary.defaultTitle")}
          </Text>
        </RouteFocusModal.Title>
        <Button size="small" variant="secondary" asChild>
          <Link to={`/orders/${orderId}/returns`} replace>
            {t("orders.returns.create")}
          </Link>
        </Button>
      </RouteFocusModal.Body>
    </>
  )
}
