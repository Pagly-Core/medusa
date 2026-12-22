import { Button, Text } from "@medusajs/ui"
import { ComponentType, useCallback, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import {
  RouteFocusModal,
  RouteModalGuard,
  useRouteModal,
} from "../../../../../components/modals"
import { useStateAwareTo } from "../../../../../components/modals/hooks/use-state-aware-to"
import { PartBoundary } from "../../../../../components/utilities/part-boundary"
import { refreshPreparedOrder } from "../../../../../hooks/api/orders"
import type { OrderFulfillmentPartProps } from "../../../../../lib/order-parts"

type Props = Pick<
  OrderFulfillmentPartProps,
  "order" | "requiresShipping" | "useCoreForm"
> & {
  Part: ComponentType<OrderFulfillmentPartProps>
}

/**
 * Pagly: a plugin part (`order.fulfillment`) in place of the preparation
 * form. It gives the part what the form takes from the modal around it.
 */
export const OrderFulfillmentPart = ({
  Part,
  order,
  requiresShipping,
  useCoreForm,
}: Props) => {
  const { handleSuccess } = useRouteModal()
  const navigate = useNavigate()
  const to = useStateAwareTo("..") as string
  // Read as the page is left, so "saved, now close" in one go never asks.
  const unsaved = useRef(false)
  const setUnsaved = useCallback((value: boolean) => {
    unsaved.current = value
  }, [])

  // However it is left (the X and Escape too), something may be prepared.
  useEffect(() => () => refreshPreparedOrder(order.id), [order.id])

  return (
    <RouteModalGuard isDirty={() => unsaved.current}>
      <PartBoundary
        onError={() => setUnsaved(false)}
        fallback={<BrokenPart useCoreForm={useCoreForm} />}
      >
        <Part
          order={order}
          requiresShipping={requiresShipping}
          close={() => navigate(to, { replace: true })}
          done={() => handleSuccess(`/orders/${order.id}`)}
          useCoreForm={useCoreForm}
          setUnsaved={setUnsaved}
        />
      </PartBoundary>
    </RouteModalGuard>
  )
}

/** Core's form only when asked for: on a carrier's order it buys a label. */
const BrokenPart = ({
  useCoreForm,
}: Pick<OrderFulfillmentPartProps, "useCoreForm">) => {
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
        <Button size="small" variant="secondary" onClick={useCoreForm}>
          {t("orders.fulfillment.create")}
        </Button>
      </RouteFocusModal.Body>
    </>
  )
}
