import { ComponentType, useState } from "react"
import { useParams, useSearchParams } from "react-router-dom"

import { RouteFocusModal } from "../../../components/modals"
import { useOrder } from "../../../hooks/api/orders"
import { getFulfillableQuantity } from "../../../lib/order-item"
import type { OrderFulfillmentPartProps } from "../../../lib/order-parts"
import { useExtension } from "../../../providers/extension-provider"
import { OrderCreateFulfillmentForm } from "./components/order-create-fulfillment-form"
import { OrderFulfillmentPart } from "./components/order-fulfillment-part"

export function OrderCreateFulfillment() {
  const { id } = useParams()

  const { order, isLoading, isFetching, isError, error } = useOrder(id!, {
    fields:
      "currency_code,*items,*items.variant,+items.variant.product.shipping_profile.id,*shipping_address,*shipping_methods,no_notification",
  })

  // Pagly: only without an order to prepare. One read before stays when
  // reading it again fails, with the work done on it.
  if (isError && !order) {
    throw error
  }

  const ready = !isLoading && order

  return (
    <RouteFocusModal>
      {ready && (
        <Preparation key={order.id} order={order} reading={isFetching} />
      )}
    </RouteFocusModal>
  )
}

/** One order's preparation, from its opening until it is left. */
const Preparation = ({
  order,
  reading,
}: Pick<OrderFulfillmentPartProps, "order"> & {
  /** Whether the order is being read again. */
  reading: boolean
}) => {
  const [searchParams] = useSearchParams()
  const asked = searchParams.get("requires_shipping")

  // Pagly: opened by its address alone, the form fulfils what is left to ship,
  // else the rest; it read a missing parameter as "no shipping" and showed no
  // items for an order of shipped goods (Pagly-Core/pagly-app#254). Decided
  // as it opens: preparing the last line that ships must not swap the lines.
  const [opened, setOpened] = useState<{ leftToShip: boolean } | null>(null)

  // Pagly: a plugin part takes the form's place until it asks for the form.
  const { getWidgets } = useExtension()
  const [Part] = getWidgets(
    "order.fulfillment"
  ) as ComponentType<OrderFulfillmentPartProps>[]
  const [coreForm, setCoreForm] = useState(false)

  // A part starts from the order as it is now: one closed halfway and opened
  // again waits for what it prepared. Core's form follows the order by itself.
  if (!opened && !(Part && reading)) {
    setOpened({
      leftToShip: !!order.items?.some(
        (item) => item.requires_shipping && getFulfillableQuantity(item) > 0
      ),
    })
  }
  if (!opened) {
    return null
  }
  const requiresShipping =
    asked === null ? opened.leftToShip : asked === "true"

  return Part && !coreForm ? (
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
