import { ComponentType, useEffect, useState } from "react"
import { useParams, useSearchParams } from "react-router-dom"

import { RouteFocusModal } from "../../../components/modals"
import { useOrderToPrepare } from "../../../hooks/api/orders"
import { isFetchError } from "../../../lib/is-fetch-error"
import { getFulfillableQuantity } from "../../../lib/order-item"
import type { OrderFulfillmentPartProps } from "../../../lib/order-parts"
import { useExtension } from "../../../providers/extension-provider"
import { OrderCreateFulfillmentForm } from "./components/order-create-fulfillment-form"
import { OrderFulfillmentPart } from "./components/order-fulfillment-part"
import { PreparationWait } from "./components/preparation-frame"

/** How long the order may take to be read before the modal says so. */
const READ_LIMIT = 10_000

export function OrderCreateFulfillment() {
  const { id } = useParams()

  return (
    <RouteFocusModal>
      <Preparation key={id} id={id!} />
    </RouteFocusModal>
  )
}

/** One order's preparation, from its opening until it is left. */
const Preparation = ({ id }: { id: string }) => {
  const [searchParams] = useSearchParams()
  const asked = searchParams.get("requires_shipping")

  // Pagly: a plugin part takes the form's place until it asks for the form.
  const { getWidgets } = useExtension()
  const [Part] = getWidgets(
    "order.fulfillment"
  ) as ComponentType<OrderFulfillmentPartProps>[]
  const [coreForm, setCoreForm] = useState(false)
  const wanted = Part && !coreForm ? "part" : "form"

  const { order, isStale, isFetching, error, readAgain } = useOrderToPrepare(id, {
    fields:
      "currency_code,*items,*items.variant,+items.variant.product.shipping_profile.id,*shipping_address,*shipping_methods,no_notification",
  })

  // Pagly: the part and the form start from the order as it is now, never
  // from one known to be old (closed halfway, something is prepared already).
  // Once there, they stay: a later read that fails takes no work away.
  const [shown, setShown] = useState<"part" | "form" | null>(null)
  // Pagly: opened by its address alone, the form fulfils what is left to ship,
  // else the rest; it read a missing parameter as "no shipping" and showed no
  // items for an order of shipped goods (Pagly-Core/pagly-app#254). Decided
  // as it opens: preparing the last line that ships must not swap the lines.
  const [leftToShip, setLeftToShip] = useState<boolean | null>(null)
  const [slow, setSlow] = useState(false)

  if (shown !== wanted && order && !isStale) {
    setShown(wanted)
    setSlow(false)
    if (leftToShip === null) {
      setLeftToShip(
        !!order.items?.some(
          (item) => item.requires_shipping && getFulfillableQuantity(item) > 0
        )
      )
    }
  }

  const waiting = shown !== wanted
  const loading = waiting && isFetching && !slow

  useEffect(() => {
    if (!loading) {
      return
    }
    const limit = setTimeout(() => setSlow(true), READ_LIMIT)
    return () => clearTimeout(limit)
  }, [loading])

  if (waiting || !order) {
    // The session ended: the page's own error asks to sign in again.
    if (!isFetching && isFetchError(error) && error.status === 401) {
      throw error
    }

    // Not being read and still old: it failed, or there is no connection.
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

  const requiresShipping = asked === null ? !!leftToShip : asked === "true"

  return Part && shown === "part" ? (
    <OrderFulfillmentPart
      Part={Part}
      order={order}
      requiresShipping={requiresShipping}
      useCoreForm={() => setCoreForm(true)}
    />
  ) : (
    <OrderCreateFulfillmentForm
      order={order}
      requiresShipping={requiresShipping}
    />
  )
}
