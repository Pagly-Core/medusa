import { ComponentType, useEffect, useState } from "react"
import { Navigate, useParams, useSearchParams } from "react-router-dom"

import { RouteFocusModal } from "../../../components/modals"
import { useOrderToPrepare } from "../../../hooks/api/orders"
import { isFetchError } from "../../../lib/is-fetch-error"
import type { OrderReversalPartProps } from "../../../lib/order-parts"
import { useExtension } from "../../../providers/extension-provider"
import { PreparationWait } from "../order-create-fulfillment/components/preparation-frame"
import { DEFAULT_FIELDS } from "../order-detail/constants"
import { OrderReversalPart } from "./components/order-reversal-part"

/** How long the order may take to be read before the modal says so. */
const READ_LIMIT = 10_000

/**
 * Pagly: a plugin's screen for what comes back from an order and what goes
 * out in its place (`order.reversal`). Core has none: without a plugin its
 * address gives core's return form.
 */
export function OrderReversal() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const { getWidgets } = useExtension()
  const [Part] = getWidgets(
    "order.reversal"
  ) as ComponentType<OrderReversalPartProps>[]

  if (!Part) {
    return <Navigate to={`/orders/${id}/returns`} replace />
  }

  const requestId = searchParams.get("request") ?? undefined
  const reversalId = searchParams.get("reversal") ?? undefined

  return (
    <RouteFocusModal>
      <Reversal
        key={[id, requestId, reversalId].join()}
        id={id!}
        Part={Part}
        requestId={requestId}
        reversalId={reversalId}
      />
    </RouteFocusModal>
  )
}

type ReversalProps = Pick<
  OrderReversalPartProps,
  "requestId" | "reversalId"
> & {
  id: string
  Part: ComponentType<OrderReversalPartProps>
}

/** One order's return screen, from its opening until it is left. */
const Reversal = ({ id, Part, requestId, reversalId }: ReversalProps) => {
  // As the order page reads it, so it is there with the modal.
  const { order, isFetching, error, readAgain } = useOrderToPrepare(id, {
    fields: DEFAULT_FIELDS,
  })
  const [slow, setSlow] = useState(false)
  const loading = !order && isFetching && !slow

  useEffect(() => {
    if (!loading) {
      return
    }
    const limit = setTimeout(() => setSlow(true), READ_LIMIT)
    return () => clearTimeout(limit)
  }, [loading])

  if (!order) {
    // The session ended: the page's own error asks to sign in again.
    if (!isFetching && isFetchError(error) && error.status === 401) {
      throw error
    }

    return (
      <PreparationWait
        failed={!loading}
        onRetry={() => {
          setSlow(false)
          readAgain()
        }}
      />
    )
  }

  return (
    <OrderReversalPart
      Part={Part}
      order={order as OrderReversalPartProps["order"]}
      requestId={requestId}
      reversalId={reversalId}
    />
  )
}
