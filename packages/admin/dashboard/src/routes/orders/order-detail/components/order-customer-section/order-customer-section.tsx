import { PencilSquare } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Container, Copy, Heading, IconButton, Text } from "@medusajs/ui"
import { ComponentType } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { CustomerInfo } from "../../../../../components/common/customer-info"
import { useOrders } from "../../../../../hooks/api/orders"
import {
  getFormattedAddress,
  isSameAddress,
} from "../../../../../lib/addresses"
import { useExtension } from "../../../../../providers/extension-provider"

type OrderCustomerSectionProps = {
  order: HttpTypes.AdminOrder
}

/** What a plugin part in `order.details.customer` receives. */
type CustomerPartProps = { data: HttpTypes.AdminOrder }

/**
 * Pagly: who bought and how to reach them, where the order goes, who the
 * invoice goes to, and the plugin parts about them (what they left at
 * checkout). Each is a section of its own in the plain side column; a part
 * that draws nothing leaves no empty section.
 */
export const OrderCustomerSection = ({ order }: OrderCustomerSectionProps) => {
  const { t } = useTranslation()
  const { getWidgets } = useExtension()
  const parts = getWidgets(
    "order.details.customer" as any
  ) as ComponentType<CustomerPartProps>[]
  // A sale in person can say nothing of who bought.
  const isNobody =
    !order.customer &&
    !order.email &&
    !order.shipping_address?.phone &&
    !order.shipping_address?.first_name &&
    !order.billing_address?.phone

  return (
    <>
      <Container className="divide-y p-0">
        <Header />
        {isNobody ? (
          <div className="flex items-center justify-between gap-x-2 px-6 py-4">
            <Text
              size="small"
              leading="compact"
              className="text-ui-fg-subtle"
            >
              {t("orders.customer.none")}
            </Text>
            <Pencil to="email" label={t("email.editHeader")} />
          </div>
        ) : (
          <>
            <CustomerSummary order={order} />
            <CustomerInfo.Contact
              data={order}
              emailAction={
                <Pencil to="email" label={t("email.editHeader")} />
              }
            />
          </>
        )}
        <CustomerInfo.Company data={order} />
      </Container>
      <ShippingAddress order={order} />
      <Container className="p-0">
        <Billing order={order} />
      </Container>
      {parts.map((Part, index) => (
        <Container key={index} className="p-0 empty:hidden">
          <Part data={order} />
        </Container>
      ))}
    </>
  )
}

/** Pagly: edits what it stands beside. */
const Pencil = ({ to, label }: { to: string; label: string }) => (
  <IconButton
    size="small"
    variant="transparent"
    className="max-md:size-11"
    asChild
  >
    <Link to={to} aria-label={label}>
      <PencilSquare />
    </Link>
  </IconButton>
)

/** Pagly: where the order goes, moved here from Envío, with copy and edit. */
const ShippingAddress = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()
  const address = getFormattedAddress({ address: order.shipping_address })

  return (
    <Container className="p-0">
      <div className="flex items-center justify-between gap-x-2 px-6 pb-2 pt-4">
        <Heading level="h2">{t("orders.customer.shippingAddress")}</Heading>
        <div className="flex items-center gap-x-1">
          {!!address.length && (
            <Copy content={address.join("\n")} className="text-ui-fg-muted" />
          )}
          <Pencil
            to="shipping-address"
            label={t("addresses.shippingAddress.editHeader")}
          />
        </div>
      </div>
      {address.length ? (
        <Text size="small" leading="compact" className="px-6 pb-4">
          {address.map((line, i) => (
            <span key={i} className="break-words">
              {line}
              <br />
            </span>
          ))}
        </Text>
      ) : (
        // With none yet, the pencil is where one is added.
        <Text
          size="small"
          leading="compact"
          className="text-ui-fg-subtle px-6 pb-4"
        >
          {t("orders.customer.noShippingAddress")}
        </Text>
      )}
    </Container>
  )
}

/**
 * Pagly: who bought, as the Companion App shows it: their initial, name and
 * how many orders they placed, and since when they're a customer.
 */
const CustomerSummary = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t, i18n } = useTranslation()
  const customer = order.customer
  const { count } = useOrders(
    { customer_id: [customer?.id ?? ""], limit: 1, fields: "id" } as any,
    { enabled: !!customer?.id }
  )

  if (!customer) {
    // Bought with no email: they are nobody's customer page.
    const { first_name, last_name } = order.shipping_address ?? {}
    const buyer = [first_name, last_name].filter(Boolean).join(" ")
    return order.customer_id ? (
      <CustomerInfo.ID data={order} />
    ) : buyer ? (
      <Text size="small" leading="compact" weight="plus" className="px-6 py-4">
        {buyer}
      </Text>
    ) : null
  }

  const name =
    [customer.first_name, customer.last_name].filter(Boolean).join(" ") ||
    customer.email
  // A customer read without its creation date says no "since".
  const since = customer.created_at
    ? new Date(customer.created_at as string | Date)
    : null
  const sinceText =
    !since || Number.isNaN(since.getTime())
      ? null
      : since.toDateString() === new Date().toDateString()
      ? t("orders.customer.sinceToday")
      : new Intl.DateTimeFormat(i18n.language, {
          month: "short",
          year: "numeric",
        }).format(since)

  return (
    <div className="flex items-center gap-x-3 px-5 py-[15px]">
      <span
        aria-hidden
        className="txt-compact-small-plus flex size-[34px] shrink-0 items-center justify-center rounded-full bg-[#acb1f1] text-[#2b2f7a]"
      >
        {(name || "?")[0]?.toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-col">
        <Link
          to={`/customers/${customer.id}`}
          className="txt-compact-small-plus text-ui-fg-base truncate hover:underline"
        >
          {name}
        </Link>
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          {[
            count !== undefined ? t("orders.list.orderCount", { count }) : null,
            sinceText ? t("orders.customer.since", { since: sinceText }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </div>
    </div>
  )
}

const Billing = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()
  const own =
    !!order.billing_address &&
    !isSameAddress(order.shipping_address, order.billing_address)

  return (
    <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
      <Text size="small" leading="compact" weight="plus">
        {t("orders.customer.billing")}
      </Text>
      <div className="flex items-start justify-between gap-x-2">
        {own ? (
          <Text size="small" leading="compact">
            {getFormattedAddress({ address: order.billing_address }).map(
              (line, i) => (
                <span key={i} className="break-words">
                  {line}
                  <br />
                </span>
              )
            )}
          </Text>
        ) : (
          <Text size="small" leading="compact" className="text-ui-fg-muted">
            {t(
              // Like the shipping only when there is one to be like.
              order.shipping_address
                ? "orders.customer.billingSameAsShipping"
                : "orders.customer.noBillingAddress"
            )}
          </Text>
        )}
        <div className="-my-1 shrink-0 max-md:-my-3">
          <Pencil
            to="billing-address"
            label={t("addresses.billingAddress.editHeader")}
          />
        </div>
      </div>
    </div>
  )
}

const Header = () => {
  const { t } = useTranslation()

  return (
    <div className="px-6 py-4">
      <Heading level="h2">{t("fields.customer")}</Heading>
    </div>
  )
}
