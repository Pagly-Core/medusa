import {
  FilterableOrderProps,
  IFileModuleService,
  OrderDTO,
} from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MathBN,
  Modules,
  deduplicate,
} from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { json2csv } from "json-2-csv"

import {
  setStatuses,
  withoutUnasked,
  withStatusFields,
} from "../utils/aggregate-status"

export type ExportOrdersStepInput = {
  batch_size?: number | string
  select: string[]
  filter?: FilterableOrderProps
}

export type ExportOrdersStepOutput = {
  id: string
  filename: string
}

export const exportOrdersStepId = "export-orders"

// Pagly: the credit lines that say money went back outside the payments, as
// store credit or by hand; their amounts are negative. The dashboard's
// `credit-kinds.ts` names every kind.
const GIVEN_BACK = ["refund", "pagly_return_by_hand"]

/**
 * Pagly: what gift cards and store credit paid of an order and what was given
 * back for it, as its page says them. Nothing works these out: the columns
 * were empty.
 */
const getSettledTotals = (order: any) => {
  // A refund over what was owed writes a credit line under its reason's words,
  // which can be the same as one of these references.
  const reasons = (order.payment_collections ?? [])
    .flatMap(({ payments }) => payments ?? [])
    .flatMap(({ refunds }) => refunds ?? [])
    .flatMap(({ refund_reason }) => refund_reason ?? [])
  const creditLines = (order.credit_lines ?? []).filter(
    ({ amount, reference, reference_id }) =>
      MathBN.lte(amount, 0) ||
      !reasons.some(
        ({ label, code }) => label === reference && code === reference_id
      )
  )
  const inCreditLines = (references: string[]) =>
    MathBN.sum(
      ...creditLines
        .filter(({ reference }) => references.includes(reference))
        .map(({ amount }) => amount)
    )
  const refunded = MathBN.sum(
    ...(order.payment_collections ?? []).map(
      ({ refunded_amount }) => refunded_amount ?? 0
    )
  )

  return {
    gift_card_total: inCreditLines(["gift-card"]).toNumber(),
    store_credit_total: inCreditLines(["store-credit"]).toNumber(),
    refunded_total: MathBN.sub(refunded, inCreditLines(GIVEN_BACK)).toNumber(),
  }
}

// Pagly: what a row's amounts are read from, whatever its caller selects.
const AMOUNT_FIELDS = [
  "currency_code",
  "total",
  "tax_total",
  "discount_total",
  "discount_tax_total",
  "item_subtotal",
  "original_item_total",
  "shipping_subtotal",
  "original_shipping_total",
  "credit_line_total",
  "shipping_methods.*",
]

/**
 * Pagly: the decimals the order's page writes a currency with. Not the ones of
 * `defaultCurrencies`, which gives none to some that have cents (CRC).
 */
const getDecimals = (currencyCode?: string) =>
  /^[a-z]{3}$/i.test(currencyCode ?? "")
    ? new Intl.NumberFormat("en", {
        style: "currency",
        currency: currencyCode,
      }).resolvedOptions().maximumFractionDigits!
    : 2

/**
 * Pagly: a row's amounts, in its currency's decimals, that add up to its total:
 * subtotal + shipping − discount − gift cards − store credit + adjustments, and
 * the taxes when they aren't included. With prices that include them every
 * amount has them, as on the order's page; otherwise none does. Shipping is
 * before its discount, which is in the discount.
 */
const getAmounts = (order: any) => {
  const digits = getDecimals(order.currency_code)
  const settled = getSettledTotals(order)
  const lines = [...(order.items ?? []), ...(order.shipping_methods ?? [])]
  // What costs nothing has no taxes to be in it or apart, whatever it says: a
  // return sent for nothing is written as if they were apart.
  const priced = lines.filter(
    ({ unit_price, amount }) => !MathBN.eq(unit_price ?? amount ?? 0, 0)
  )
  const isTaxIncluded =
    !!order.items?.length &&
    (priced.length ? priced : lines).every(
      ({ is_tax_inclusive }) => is_tax_inclusive
    )

  const amounts = {
    subtotal: isTaxIncluded ? order.original_item_total : order.item_subtotal,
    shipping_total: isTaxIncluded
      ? order.original_shipping_total
      : order.shipping_subtotal,
    discount_total: isTaxIncluded
      ? order.discount_total
      : MathBN.sub(order.discount_total ?? 0, order.discount_tax_total ?? 0),
    gift_card_total: settled.gift_card_total,
    store_credit_total: settled.store_credit_total,
    // Every other credit line: a refund without a return, what the store paid.
    // Above zero it raised the total.
    adjustments_total: MathBN.sub(
      MathBN.add(settled.gift_card_total, settled.store_credit_total),
      order.credit_line_total ?? 0
    ),
    refunded_total: settled.refunded_total,
    tax_total: order.tax_total,
    total: order.total,
  }
  const rounded = Object.fromEntries(
    Object.entries(amounts).map(([name, amount]) => [
      name,
      MathBN.convert(amount ?? 0, digits),
    ])
  ) as Record<keyof typeof amounts, ReturnType<typeof MathBN.convert>>

  // Each is rounded by itself, and half a cent in two of them leaves the row
  // one off: the discount takes it, or else what isn't zero. A bigger
  // difference isn't rounding, and is left to be seen.
  const missing = MathBN.sub(
    rounded.total,
    MathBN.sub(
      MathBN.add(
        rounded.subtotal,
        rounded.shipping_total,
        isTaxIncluded ? 0 : rounded.tax_total,
        rounded.adjustments_total
      ),
      rounded.discount_total,
      rounded.gift_card_total,
      rounded.store_credit_total
    )
  )
  if (MathBN.gt(MathBN.abs(missing), MathBN.div(4, 10 ** digits))) {
    // Nothing takes it.
  } else if (!rounded.discount_total.isZero()) {
    rounded.discount_total = rounded.discount_total.minus(missing)
  } else if (!rounded.adjustments_total.isZero()) {
    rounded.adjustments_total = rounded.adjustments_total.plus(missing)
  } else {
    rounded.subtotal = rounded.subtotal.plus(missing)
  }

  return {
    Subtotal: rounded.subtotal.toNumber(),
    "Shipping Total": rounded.shipping_total.toNumber(),
    "Discount Total": rounded.discount_total.toNumber(),
    "Gift Card Total": rounded.gift_card_total.toNumber(),
    "Store Credit Total": rounded.store_credit_total.toNumber(),
    "Adjustments Total": rounded.adjustments_total.toNumber(),
    "Refunded Total": rounded.refunded_total.toNumber(),
    "Tax Total": rounded.tax_total.toNumber(),
    "Tax Included": isTaxIncluded,
    Total: rounded.total.toNumber(),
  }
}

const normalizeOrderForExport = (
  order: OrderDTO,
  amounts: ReturnType<typeof getAmounts>
): object => {
  const order_ = order as any
  const customer = order_.customer || {}
  const shippingAddress = order_.shipping_address || {}

  return JSON.parse(
    JSON.stringify({
      Order_ID: order.id,
      // Pagly: the store's own number when it has one, as every screen says it
      Display_ID: order_.custom_display_id || order.display_id,
      "Order status": order.status,
      Date: order.created_at,
      "Customer First name": customer.first_name || "",
      "Customer Last name": customer.last_name || "",
      "Customer Email": customer.email || "",
      "Customer ID": customer.id || "",
      "Shipping Address 1": shippingAddress.address_1 || "",
      "Shipping Address 2": shippingAddress.address_2 || "",
      "Shipping Country Code": shippingAddress.country_code || "",
      "Shipping City": shippingAddress.city || "",
      "Shipping Postal Code": shippingAddress.postal_code || "",
      "Shipping Region ID": order.region_id,
      "Fulfillment Status": order_.fulfillment_status,
      "Payment Status": order_.payment_status,
      ...amounts,
      "Currency Code": order.currency_code,
    })
  )
}

export const exportOrdersStep = createStep(
  exportOrdersStepId,
  async (input: ExportOrdersStepInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const fileModule = container.resolve(Modules.FILE)

    const filename = `${Date.now()}-order-exports.csv`
    const { writeStream, promise, fileKey } = await fileModule.getUploadStream({
      filename,
      mimeType: "text/csv",
    })

    const pageSize = !isNaN(parseInt(input?.batch_size as string))
      ? parseInt(input?.batch_size as string, 10)
      : 50

    let page = 0
    let hasHeader = false

    const fields = deduplicate([
      ...withStatusFields([...input.select, "items.*"]),
      ...AMOUNT_FIELDS,
      "id",
      "display_id",
      "custom_display_id",
      "status",
      "customer.*",
      "shipping_address.*",
      "payment_collections.status",
      "payment_collections.amount",
      "payment_collections.captured_amount",
      "payment_collections.refunded_amount",
      "credit_lines.amount",
      "credit_lines.reference",
      "credit_lines.reference_id",
      "payment_collections.payments.refunds.refund_reason.label",
      "payment_collections.payments.refunds.refund_reason.code",
      "fulfillments.packed_at",
      "fulfillments.shipped_at",
      "fulfillments.delivered_at",
      "fulfillments.canceled_at",
    ])

    while (true) {
      const { data: orders } = await query.graph({
        entity: "order",
        filters: {
          ...input.filter,
          status: {
            $ne: "draft",
          },
        },
        pagination: {
          skip: page * pageSize,
          take: pageSize,
        },
        fields,
      })

      if (orders.length === 0) {
        break
      }

      for (let i = 0; i < orders.length; i++) {
        const order = orders[i]
        const order_ = order as any

        setStatuses(order_)
        const amounts = getAmounts(order_)

        delete order_.version
        delete order.payment_collections
        delete order.fulfillments
        withoutUnasked(order_, [...input.select, "items"])

        orders[i] = normalizeOrderForExport(order, amounts)
      }

      const batchCsv = json2csv(orders, {
        prependHeader: !hasHeader,
        arrayIndexesAsKeys: true,
        expandNestedObjects: true,
        expandArrayObjects: true,
        unwindArrays: false,
        preventCsvInjection: true,
        emptyFieldValue: "",
      })

      const ok = writeStream.write((hasHeader ? "\n" : "") + batchCsv)
      if (!ok) {
        await new Promise((resolve) => writeStream.once("drain", resolve))
      }

      hasHeader = true

      if (orders.length < pageSize) {
        break
      }

      page += 1
    }

    writeStream.end()

    await promise

    return new StepResponse(
      { id: fileKey, filename } as ExportOrdersStepOutput,
      fileKey
    )
  },
  async (fileId, { container }) => {
    if (!fileId) {
      return
    }

    const fileModule: IFileModuleService = container.resolve(Modules.FILE)
    await fileModule.deleteFiles(fileId)
  }
)
