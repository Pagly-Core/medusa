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
  withoutTotal,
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
 * Pagly: what gift cards paid of an order and what was given back for it, as
 * its page says them. Nothing works these two out: the columns were empty.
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
    refunded_total: MathBN.sub(refunded, inCreditLines(GIVEN_BACK)).toNumber(),
  }
}

const normalizeOrderForExport = (
  order: OrderDTO,
  settled: ReturnType<typeof getSettledTotals>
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
      Subtotal: order.subtotal,
      "Shipping Total": order.shipping_total,
      "Discount Total": order.discount_total,
      "Gift Card Total": settled.gift_card_total,
      "Refunded Total": settled.refunded_total,
      "Tax Total": order.tax_total,
      Total: order.total,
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

      // Pagly: see `withoutTotal`.
      const unpriced = withoutTotal(orders as any)
      const { data: totals } = unpriced.length
        ? await query.graph({
            entity: "order",
            filters: { id: unpriced },
            fields: ["id", "total"],
          })
        : { data: [] }

      for (let i = 0; i < orders.length; i++) {
        const order = orders[i]
        const order_ = order as any

        setStatuses(order_, totals)
        const settled = getSettledTotals(order_)

        delete order_.version
        delete order.payment_collections
        delete order.fulfillments
        withoutUnasked(order_, [...input.select, "items"])

        orders[i] = normalizeOrderForExport(order, settled)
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
