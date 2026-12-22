import { Button, Text } from "@medusajs/ui"
import { ComponentType, useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import {
  RouteFocusModal,
  RouteModalGuard,
  UnsavedPrompt,
  useRouteModal,
} from "../../../../../components/modals"
import { useLeft } from "../../../../../components/modals/hooks/use-left"
import { useStateAwareTo } from "../../../../../components/modals/hooks/use-state-aware-to"
import { PartBoundary } from "../../../../../components/utilities/part-boundary"
import { refreshLeftOrder } from "../../../../../hooks/api/orders"
import type { OrderFulfillmentPartProps } from "../../../../../lib/order-parts"
import { PreparationFrame } from "../preparation-frame"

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
  const refreshed = useRef(false)
  useEffect(
    () => () => {
      if (!refreshed.current) {
        refreshLeftOrder(order.id)
      }
    },
    [order.id]
  )

  // Buying a label can take 20 seconds: whoever left meanwhile isn't moved.
  const left = useLeft()
  const close = () => {
    if (!left.current) {
      navigate(to, { replace: true })
    }
  }
  const done = () => {
    refreshed.current = true
    refreshLeftOrder(order.id)
    if (!left.current) {
      handleSuccess(`/orders/${order.id}`)
    }
  }

  // Core's form takes the part's place in the same route: the guard can't see it.
  const [asking, setAsking] = useState(false)
  const toCoreForm = () => {
    // Before the form is drawn: it waits for the order this marks as old.
    refreshed.current = true
    refreshLeftOrder(order.id)
    useCoreForm()
  }
  const openCoreForm = () =>
    unsaved.current ? setAsking(true) : toCoreForm()

  return (
    <RouteModalGuard isDirty={() => unsaved.current}>
      <PreparationFrame>
        <PartBoundary
          onError={() => setUnsaved(false)}
          fallback={<BrokenPart useCoreForm={openCoreForm} />}
          loading={<RouteFocusModal.Header />}
        >
          <Part
            order={order}
            requiresShipping={requiresShipping}
            close={close}
            done={done}
            useCoreForm={openCoreForm}
            setUnsaved={setUnsaved}
          />
        </PartBoundary>
      </PreparationFrame>
      <UnsavedPrompt
        open={asking}
        onCancel={() => setAsking(false)}
        onContinue={toCoreForm}
      />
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
