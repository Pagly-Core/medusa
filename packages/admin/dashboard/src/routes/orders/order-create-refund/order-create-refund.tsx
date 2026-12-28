import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"
import { RouteDrawer } from "../../../components/modals"
import { useOrder, usePlugins } from "../../../hooks/api"
import { useOrderOwed } from "../../../hooks/use-order-owed"
import { getLoyaltyPlugin } from "../../../lib/plugins"
import { OrderBalanceSettlementForm } from "../order-balance-settlement"
import { DEFAULT_FIELDS } from "../order-detail/constants"
import { CreateRefundForm } from "./components/create-refund-form"

export const OrderCreateRefund = () => {
  const { t } = useTranslation()
  const params = useParams()
  const { order } = useOrder(params.id!, {
    fields: DEFAULT_FIELDS,
  })

  // Pagly: read before the form, which opens with it.
  const { owed, cancel, isLoading } = useOrderOwed(params.id)

  const { plugins = [] } = usePlugins()
  const loyaltyPlugin = getLoyaltyPlugin(plugins)

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <Heading>{t("orders.payment.createRefund")}</Heading>
      </RouteDrawer.Header>

      {/* Pagly: a form for each order, or it keeps what was asked about another. */}
      {order && !isLoading && !loyaltyPlugin && (
        <CreateRefundForm
          key={order.id}
          order={order}
          owed={owed}
          gives={cancel}
        />
      )}
      {order && !isLoading && loyaltyPlugin && (
        <OrderBalanceSettlementForm
          key={order.id}
          order={order}
          owed={owed}
          gives={cancel}
        />
      )}
    </RouteDrawer>
  )
}
