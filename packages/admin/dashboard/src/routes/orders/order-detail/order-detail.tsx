import { HttpTypes } from "@medusajs/types"
import { ComponentType } from "react"
import { useLoaderData, useParams } from "react-router-dom"

import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import { TwoColumnPage } from "../../../components/layout/pages"
import { useOrder, useOrderPreview } from "../../../hooks/api/orders"
import { usePlugins } from "../../../hooks/api/plugins"
import { useExtension } from "../../../providers/extension-provider"
import { OrderActivitySection } from "./components/order-activity-section"
import { OrderCustomerSection } from "./components/order-customer-section"
import { OrderFulfillmentSection } from "./components/order-fulfillment-section"
import { OrderGeneralSection } from "./components/order-general-section"
import { OrderProgress } from "./components/order-progress"
import { OrderPaymentSection } from "./components/order-payment-section"
import { OrderSummarySection } from "./components/order-summary-section"
import { DEFAULT_FIELDS, ExtendedOrder } from "./constants"
import { orderLoader } from "./loader"

/** What a plugin card in `order.details.side` receives. */
type SideCardProps = { data: HttpTypes.AdminOrder }

export const OrderDetail = () => {
  const initialData = useLoaderData() as Awaited<ReturnType<typeof orderLoader>>

  const { id } = useParams()
  const { plugins = [] } = usePlugins()
  const { getWidgets } = useExtension()
  const sideCards = getWidgets(
    "order.details.side" as any
  ) as ComponentType<SideCardProps>[]

  const { order, isLoading, isError, error } = useOrder(
    id!,
    {
      fields: DEFAULT_FIELDS,
    },
    {
      initialData,
    }
  )

  // TODO: Retrieve endpoints don't have an order ability, so a JS sort until this is available
  if (order) {
    order.items = order.items.sort((itemA: any, itemB: any) => {
      if (itemA.created_at > itemB.created_at) {
        return 1
      }

      if (itemA.created_at < itemB.created_at) {
        return -1
      }

      return 0
    })
  }

  const { order: orderPreview, isLoading: isPreviewLoading } = useOrderPreview(
    id!
  )

  // Pagly: only without an order to show. One read before stays when reading
  // it again fails, with whatever is open over it (the preparation, a drawer).
  if (isError && !order) {
    throw error
  }

  if (isLoading || !order || isPreviewLoading) {
    return (
      <TwoColumnPageSkeleton mainSections={4} sidebarSections={2} showJSON />
    )
  }

  // Pagly: a fixed page (Companion App Figma). The header and where the
  // order stands, with its next step, span both columns; then what happened,
  // the shipping (its buttons) and the money, and on the side the customer,
  // drawn plain like Shopify's: no card per section. Plugin
  // parts go in the order zones (next, line, shipping, payment, customer,
  // discount), and whole plugin cards end the side column (side). Below
  // 1280px the side column follows.
  return (
    <div className="flex flex-col gap-y-5">
      <OrderGeneralSection order={order as ExtendedOrder} />
      <OrderProgress order={order} orderPreview={orderPreview} />
      <TwoColumnPage
        widgets={NO_PAGE_WIDGETS}
        data={order}
        showJSON
        hasOutlet
        spacing="pagly"
      >
        <TwoColumnPage.Main>
          <OrderActivitySection order={order as ExtendedOrder} />
          <OrderFulfillmentSection order={order as ExtendedOrder} />
          <OrderPaymentSection order={order as ExtendedOrder} plugins={plugins} />
          <OrderSummarySection order={order} plugins={plugins} />
        </TwoColumnPage.Main>
        <TwoColumnPage.Sidebar plain>
          <OrderCustomerSection order={order} />
          {sideCards.map((Card, index) => (
            <Card key={index} data={order} />
          ))}
        </TwoColumnPage.Sidebar>
      </TwoColumnPage>
    </div>
  )
}

const NO_PAGE_WIDGETS = { before: [], after: [], sideBefore: [], sideAfter: [] }

