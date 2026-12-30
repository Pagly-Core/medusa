import { Plus, ReceiptPercent } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import {
  Button,
  clx,
  Container,
  Divider,
  Heading,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"
import { useConvertDraftOrder } from "../../hooks/api/draft-orders"
import { PluginParts } from "@medusajs/dashboard/components"
import { getLocaleAmount, getStylizedAmount } from "@medusajs/dashboard/lib"
import { isDefaultVariantTitle } from "../../lib/utils/default-names"
import { isTaxIncluded } from "../../lib/utils/tax-utils"
import { ActionMenu } from "../common/action-menu"
import { Thumbnail } from "../common/thumbnail"

interface SummarySectionProps {
  order: HttpTypes.AdminOrder & {
    promotions: (HttpTypes.AdminPromotion | null)[]
  }
}

export const SummarySection = ({ order }: SummarySectionProps) => {
  // Pagly: copy comes from the plugin's catalogs in src/admin/i18n.
  const { t } = useTranslation()
  // Pagly: a deleted promotion stays on the draft as an empty entry, with nothing to link to.
  const promotions = (order.promotions || []).filter(
    (promotion): promotion is HttpTypes.AdminPromotion => !!promotion
  )

  const taxIncluded = isTaxIncluded(order)

  return (
    <Container className="p-0 overflow-hidden">
      <div className="px-6 py-4 flex items-center justify-between gap-x-4">
        <Heading>{t("fields.summary")}</Heading>
        <ActionMenu
          groups={[
            {
              actions: [
                {
                  label: t("draftOrders.items.header"),
                  icon: <Plus />,
                  to: "items",
                },
              ],
            },
            {
              actions: [
                {
                  label: t("draftOrders.promotions.header"),
                  icon: <ReceiptPercent />,
                  to: "promotions",
                },
              ],
            },
          ]}
        />
      </div>
      <Divider variant="dashed" />
      <div>
        {order.items
          .sort((a, b) => {
            // sort the items so items with no variant id go last
            if (a.variant_id && !b.variant_id) {
              return -1
            }

            return 1
          })
          .map((item, idx) => (
            <div key={item.id}>
              <Item
                item={item}
                currencyCode={order.currency_code}
                taxIncluded={taxIncluded}
              />
              {idx !== order.items.length - 1 && <Divider variant="dashed" />}
            </div>
          ))}
      </div>
      <Divider variant="dashed" />
      <Total
        currencyCode={order.currency_code}
        total={order.total}
        shippingTotal={
          taxIncluded ? order.original_shipping_total : order.shipping_subtotal
        }
        discountTotal={order.discount_total}
        promotions={promotions}
        taxIncluded={taxIncluded}
        taxTotal={taxIncluded ? order.tax_total : order.original_tax_total}
        itemsTotal={
          taxIncluded ? order.original_item_total : order.item_subtotal
        }
        itemCount={
          order.items?.reduce((acc, item) => acc + item.quantity, 0) || 0
        }
      />
      <Divider variant="dashed" />
      <Footer order={order} />
    </Container>
  )
}

interface ItemProps {
  item: HttpTypes.AdminOrderLineItem
  currencyCode: string
  taxIncluded: boolean
}

const Item = ({ item, currencyCode, taxIncluded }: ItemProps) => {
  return (
    <div className="px-6 py-4 grid grid-cols-2 gap-3">
      <div className="flex items-center gap-x-3">
        {/* Only display a thumbnail for non-custom items */}
        {item.variant_id && (
          <Thumbnail thumbnail={item.thumbnail} alt={item.title} />
        )}
        <div>
          <div className="flex items-center gap-x-1">
            <Text size="small" weight="plus" leading="compact">
              {item.product_title || item.title}
            </Text>
            {/* Pagly: a one-version product is named by its title alone. */}
            {item.variant_title &&
              !isDefaultVariantTitle(item.variant_title) && (
                <Text
                  size="small"
                  leading="compact"
                  className="text-ui-fg-subtle"
                >
                  ({item.variant_title})
                </Text>
              )}
          </div>
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            {item.variant_sku}
          </Text>
        </div>
      </div>
      <div className="grid grid-cols-3 items-center gap-3 [&>div]:text-right text-ui-fg-subtle">
        <div>
          <Text>{getLocaleAmount(item.unit_price, currencyCode)}</Text>
        </div>
        <div>
          <Text>{item.quantity}x</Text>
        </div>
        <div>
          {/* Pagly: with its taxes when the subtotal under it has them. */}
          <Text>
            {getLocaleAmount(
              taxIncluded ? item.original_total : item.subtotal,
              currencyCode
            )}
          </Text>
        </div>
      </div>
    </div>
  )
}

/**
 * Pagly: the discount as its row writes it, so that the rows add up to the
 * total to the cent. Each is rounded by itself, and half a cent in two of them
 * ($ 12,95 at 10% off) leaves the sum one off. A bigger difference isn't
 * rounding, and is left to be seen.
 */
const discountShown = (
  discount: number,
  total: number,
  others: number[],
  currencyCode: string
) => {
  // As `getLocaleAmount` writes them: with the decimals `Intl` gives the
  // currency, and its rounding (`toFixed` rounds 424.965 the other way).
  const digits = new Intl.NumberFormat("en", {
    style: "currency",
    currency: currencyCode,
  }).resolvedOptions().maximumFractionDigits!
  const format = new Intl.NumberFormat("en", {
    useGrouping: false,
    maximumFractionDigits: digits,
  })
  const written = (amount: number) => Number(format.format(amount))
  const left =
    others.reduce((sum, amount) => sum + written(amount), 0) - written(total)

  return Math.abs(left - discount) < (others.length + 1) / 10 ** digits
    ? left
    : discount
}

interface TotalProps {
  total: number
  shippingTotal: number | null
  discountTotal: number | null
  promotions: HttpTypes.AdminPromotion[]
  /** With `taxIncluded` what is in the total; otherwise the taxes before discounts, as the discount has its own. */
  taxTotal: number | null
  taxIncluded: boolean
  currencyCode: string
  itemsTotal: number
  itemCount: number
}

const Total = ({
  total,
  discountTotal,
  shippingTotal,
  taxTotal,
  taxIncluded,
  currencyCode,
  promotions,
  itemsTotal,
  itemCount,
}: TotalProps) => {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col px-6 py-4 gap-y-2">
      {itemCount > 0 && (
        <div className="grid grid-cols-3 items-center justify-between gap-x-4 text-ui-fg-subtle">
          <Text size="small" leading="compact">
            {t("fields.subtotal")}
          </Text>
          <div className="flex items-center justify-end">
            <Text size="small" leading="compact">
              {t("general.items", { count: itemCount })}
            </Text>
          </div>
          <div className="flex items-center justify-end">
            <Text size="small" leading="compact">
              {getLocaleAmount(itemsTotal, currencyCode)}
            </Text>
          </div>
        </div>
      )}
      {shippingTotal !== null && (
        <div className="flex items-center justify-between gap-x-4 text-ui-fg-subtle">
          <Text size="small" leading="compact">
            {t("fields.shipping")}
          </Text>
          <Text size="small" leading="compact">
            {getLocaleAmount(shippingTotal, currencyCode)}
          </Text>
        </div>
      )}
      {discountTotal !== null && (
        <div
          className={clx(
            "grid grid-cols-2 items-center gap-x-4 text-ui-fg-subtle",
            {
              "grid-cols-3": !!promotions,
            }
          )}
        >
          <Text size="small" leading="compact">
            {t("fields.discount")}
          </Text>
          <div className="flex items-center justify-end gap-x-2">
            {promotions.map((promotion) => (
              <Link to={`/promotions/${promotion.id}`} key={promotion.id}>
                <Text size="small" leading="compact">
                  {promotion.code}
                </Text>
              </Link>
            ))}
          </div>
          <div className="flex items-center justify-end">
            <Text size="small" leading="compact">
              {/* Pagly: it takes off, as on the order's page. */}
              {discountTotal > 0 && "−"}
              {getLocaleAmount(
                discountTotal &&
                  discountShown(
                    discountTotal,
                    total,
                    [
                      itemsTotal,
                      shippingTotal ?? 0,
                      taxIncluded ? 0 : taxTotal ?? 0,
                    ],
                    currencyCode
                  ),
                currencyCode
              )}
            </Text>
          </div>
        </div>
      )}
      {!taxIncluded && taxTotal !== null && (
        <div className="flex items-center justify-between gap-x-4 text-ui-fg-subtle">
          <Text size="small" leading="compact">
            {t("fields.tax")}
          </Text>
          <Text size="small" leading="compact">
            {taxTotal > 0 ? getLocaleAmount(taxTotal, currencyCode) : "-"}
          </Text>
        </div>
      )}
      <div className="flex items-center justify-between gap-x-4">
        <Text size="small" leading="compact" weight="plus">
          {t("draftOrders.summary.total")}
        </Text>
        <Text
          size="small"
          leading="compact"
          weight="plus"
          className="text-right"
        >
          {getStylizedAmount(total, currencyCode)}
        </Text>
      </div>
      {/* Pagly: they are in the total already, so they go under it. */}
      {taxIncluded && !!taxTotal && (
        <div className="flex items-center justify-between gap-x-4 text-ui-fg-muted">
          <Text size="small" leading="compact">
            {t("orders.summary.taxIncluded")}
          </Text>
          <Text size="small" leading="compact">
            {getLocaleAmount(taxTotal, currencyCode)}
          </Text>
        </div>
      )}
    </div>
  )
}

const Footer = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const prompt = usePrompt()

  const { mutateAsync: convertDraftOrder, isPending } = useConvertDraftOrder(
    order.id
  )

  const handleConvert = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("draftOrders.summary.convertWarning"),
      confirmText: t("actions.continue"),
      cancelText: t("actions.cancel"),
      variant: "confirmation",
    })

    if (!res) {
      return
    }

    await convertDraftOrder(undefined, {
      onSuccess: () => {
        toast.success(t("draftOrders.summary.converted"))
        navigate(`/orders/${order.id}`)
      },
      onError: (error) => {
        toast.error(error.message)
      },
    })
  }

  return (
    <div className="px-6 py-4 flex items-center justify-end gap-x-2 bg-ui-bg-component">
      <Button
        size="small"
        variant="secondary"
        isLoading={isPending}
        onClick={handleConvert}
      >
        {t("draftOrders.summary.convert")}
      </Button>
      {/* Pagly: other ways to make it an order, of the store's plugins. */}
      <PluginParts zone="draft_order.summary.actions" data={order} />
    </div>
  )
}