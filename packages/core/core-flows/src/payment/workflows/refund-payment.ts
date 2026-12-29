import {
  BigNumberInput,
  OrderChangeDTO,
  OrderDTO,
  PaymentDTO,
} from "@medusajs/framework/types"
import {
  BigNumber,
  defaultCurrencies,
  getEpsilonFromDecimalPrecision,
  MathBN,
  MedusaError,
  OrderChangeStatus,
  OrderStatus,
  PaymentEvents,
} from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  emitEventStep,
  useQueryGraphStep,
  useRemoteQueryStep,
} from "../../common"
import { addOrderTransactionStep } from "../../order/steps/add-order-transaction"
import {
  acquireOrderLock,
  releaseOrderLock,
} from "../../order/utils/order-lock"
import { throwIfOrderHasOpenChange } from "../../order/utils/order-validation"
import { createOrderRefundCreditLinesWorkflow } from "../../order/workflows/payments/create-order-refund-credit-lines"
import { findRefundByKeyStep } from "../steps/find-refund-by-key"
import { refundPaymentStep } from "../steps/refund-payment"

/**
 * The data to refund a payment.
 */
export type RefundPaymentWorkflowInput = {
  /**
   * The ID of the payment to refund.
   */
  payment_id: string
  /**
   * The ID of the user that refunded the payment.
   */
  created_by?: string
  /**
   * The amount to refund. If not provided, the full payment amount will be refunded.
   */
  amount?: BigNumberInput
  /**
   * The note to attach to the refund.
   */
  note?: string
  /**
   * The ID of the refund reason to attach to the refund.
   */
  refund_reason_id?: string
  /**
   * A caller-supplied key that makes the refund idempotent at the payment
   * provider. Retrying the workflow with the same key never moves funds twice,
   * even when the response of the original request was lost.
   */
  idempotency_key?: string
}

/**
 * This step validates that the refund amount does not exceed the captured amount for a payment.
 * The validation accounts for currency decimal precision to handle rounding issues.
 *
 * @example
 * validateRefundPaymentExceedsCapturedAmountStep({
 *   payment: paymentData,
 *   refundAmount: 100.50
 * })
 */
export const validateRefundPaymentExceedsCapturedAmountStep = createStep(
  "validate-refund-payment-exceeds-captured-amount",
  async function ({
    payment,
    refundAmount,
  }: {
    payment: PaymentDTO
    refundAmount: BigNumberInput
  }) {
    const capturedAmount = (payment.captures || []).reduce(
      (captureAmount, next) => {
        const amountAsBigNumber = new BigNumber(
          next.raw_amount as BigNumberInput
        )
        return MathBN.add(captureAmount, amountAsBigNumber)
      },
      MathBN.convert(0)
    )

    const refundedAmount = (payment.refunds || []).reduce(
      (refundedAmount, next) => {
        const amountAsBigNumber = new BigNumber(
          next.raw_amount as BigNumberInput
        )
        return MathBN.add(refundedAmount, amountAsBigNumber)
      },
      MathBN.convert(0)
    )

    const totalRefundedAmount = MathBN.add(refundedAmount, refundAmount)

    const upperCurCode = payment.currency_code?.toUpperCase() as string
    const currencyEpsilon = getEpsilonFromDecimalPrecision(
      defaultCurrencies[upperCurCode]?.decimal_digits
    )

    if (
      MathBN.lt(
        MathBN.sub(capturedAmount, totalRefundedAmount),
        -currencyEpsilon
      )
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `You are not allowed to refund more than the captured amount`
      )
    }
  }
)

/**
 * Pagly: what a refund gives over what the order owes is written as a credit
 * line. This step refuses it while the order can't take one.
 */
export const validateRefundCreditLineStep = createStep(
  "validate-refund-credit-line",
  ({
    order,
    needsCreditLine,
    openChanges,
  }: {
    order: OrderDTO
    needsCreditLine: boolean
    openChanges: Pick<OrderChangeDTO, "change_type">[]
  }) => {
    if (needsCreditLine) {
      if (order.status === OrderStatus.CANCELED) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Cannot refund more than a canceled order owes. Refund it from the payment provider's own dashboard instead.`
        )
      }

      throwIfOrderHasOpenChange({
        openChanges,
        action: "refund more than the order owes",
      })
    }
  }
)

export const refundPaymentWorkflowId = "refund-payment-workflow"
/**
 * This workflow refunds a payment. It's used by the
 * [Refund Payment Admin API Route](https://docs.medusajs.com/api/admin/payments/refund-payment).
 *
 * You can use this workflow within your own customizations or custom workflows, allowing you
 * to refund a payment in your custom flows.
 *
 * The workflow returns the **payment**, not the refund it created, and the payment is
 * retrieved before the refund is issued. So its `refunds` property doesn't include the
 * new refund. To get the refund itself, retrieve the payment again after the workflow
 * resolves, or use the Payment Module's `refundPayment` method instead.
 *
 * Pass an `idempotency_key` if the refund may be retried, such as when it's issued by a
 * background job or a return flow. The key is forwarded to the payment provider, so
 * retrying with the same key never refunds twice, even when the response of the original
 * request was lost. Without a key every run starts a new refund, so a retry whose first
 * attempt may have gone through can refund twice: only the key tells the provider that
 * the second request is the same request.
 *
 * @example
 * const { result } = await refundPaymentWorkflow(container)
 * .run({
 *   input: {
 *     payment_id: "payment_123",
 *     idempotency_key: "return_123_refund",
 *   }
 * })
 *
 * @summary
 *
 * Refund a payment.
 */
export const refundPaymentWorkflow = createWorkflow(
  refundPaymentWorkflowId,
  (input: WorkflowData<RefundPaymentWorkflowInput>) => {
    // Pagly: what it reads of the order and the payment holds until it is
    // written: they can't be canceled or refunded meanwhile.
    const paymentToLock = useRemoteQueryStep({
      entry_point: "payment",
      fields: ["id", "payment_collection_id"],
      variables: { id: input.payment_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "payment-to-lock-query" })

    const orderPaymentCollection = useRemoteQueryStep({
      entry_point: "order_payment_collection",
      fields: ["order.id"],
      variables: { payment_collection_id: paymentToLock.payment_collection_id },
      list: false,
      throw_if_key_not_found: true,
    }).config({ name: "order-payment-collection" })

    const orderLock = acquireOrderLock(orderPaymentCollection.order.id)

    const payment = useRemoteQueryStep({
      entry_point: "payment",
      fields: [
        "id",
        "payment_collection_id",
        "currency_code",
        "amount",
        "raw_amount",
        "captures.raw_amount",
        "refunds.id",
        "refunds.raw_amount",
      ],
      variables: { id: input.payment_id },
      list: false,
      throw_if_key_not_found: true,
    })

    // Pagly: the refund this one is sent again of. It isn't one more of the
    // payment, so what was captured isn't checked against it twice.
    const existingRefund = findRefundByKeyStep({
      payment,
      amount: input.amount,
      idempotency_key: input.idempotency_key,
    })
    const paymentWithOtherRefunds = transform(
      { payment, existingRefund },
      ({ payment, existingRefund }) => ({
        ...payment,
        refunds: (payment.refunds ?? []).filter(
          (refund) => refund.id !== existingRefund?.id
        ),
      })
    )

    when({ input }, ({ input }) => !!input.amount).then(() =>
      validateRefundPaymentExceedsCapturedAmountStep({
        payment: paymentWithOtherRefunds,
        refundAmount: input.amount as BigNumberInput,
      })
    )

    const order = useRemoteQueryStep({
      entry_point: "order",
      fields: [
        "id",
        "status",
        "summary",
        "total",
        "currency_code",
        "region_id",
      ],
      variables: { id: orderPaymentCollection.order.id },
      throw_if_key_not_found: true,
      list: false,
    }).config({ name: "order" })

    const refundReason = when(
      "fetch-refund-reason",
      { input },
      ({ input }) => !!input.refund_reason_id
    ).then(() => {
      return useRemoteQueryStep({
        entry_point: "refund_reason",
        fields: ["id", "label", "code"],
        variables: { id: input.refund_reason_id },
        list: false,
        throw_if_key_not_found: true,
      }).config({ name: "refund-reason" })
    })

    // A replay of an already-succeeded refund moves no funds, so the credit line
    // and the event below must not run a second time. The module de-duplicates
    // the provider call but has no way to tell the workflow it did, so the
    // replay is detected here instead.
    const refundTransaction = when(
      "fetch-refund-order-transaction",
      { existingRefund },
      ({ existingRefund }) => !!existingRefund?.id
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "order_transaction",
        fields: ["id"],
        filters: { reference: "refund", reference_id: existingRefund!.id },
        options: { isList: false },
      }).config({ name: "order-transaction-by-refund" })

      return data
    })

    const isReplay = transform(
      { refundTransaction },
      ({ refundTransaction }) => !!refundTransaction?.id
    )

    const creditLineAmount = transform(
      { order, payment, input },
      ({ order, payment, input }) => {
        const pendingDifference =
          order.summary?.raw_pending_difference! ??
          order.summary?.pending_difference! ??
          0
        const amountToRefund =
          input.amount ?? payment.raw_amount ?? payment.amount

        if (MathBN.lt(pendingDifference, 0)) {
          const amountOwed = MathBN.mult(pendingDifference, -1)

          return MathBN.gt(amountToRefund, amountOwed)
            ? MathBN.sub(amountToRefund, amountOwed)
            : 0
        }

        return amountToRefund
      }
    )

    const needsCreditLine = transform(
      { creditLineAmount, isReplay },
      ({ creditLineAmount, isReplay }) =>
        !isReplay && MathBN.gt(creditLineAmount, 0)
    )

    const { data: openChanges } = useQueryGraphStep({
      entity: "order_change",
      fields: ["id", "change_type"],
      filters: {
        order_id: order.id,
        status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
      },
    }).config({ name: "get-open-order-changes" })

    validateRefundCreditLineStep({ order, needsCreditLine, openChanges })

    const refundPayment = refundPaymentStep(input)

    // Always run, replay or not: the step skips transactions it already wrote,
    // so a retry after a half-finished attempt still records the refund.
    when({ orderPaymentCollection }, ({ orderPaymentCollection }) => {
      return !!orderPaymentCollection?.order?.id
    }).then(() => {
      const orderTransactionData = transform(
        {
          refundPayment,
          orderPaymentCollection,
          order,
          paymentWithOtherRefunds,
        },
        ({
          refundPayment,
          orderPaymentCollection,
          order,
          paymentWithOtherRefunds,
        }) => {
          // Pagly: this refund only. Another one the order doesn't have yet is
          // written, at its own amount, when it is sent again.
          const others = new Set(
            paymentWithOtherRefunds.refunds.map(({ id }) => id)
          )
          const made = refundPayment.refunds?.filter(({ id }) => !others.has(id))

          return made?.map((refund) => {
            return {
              order_id: orderPaymentCollection.order.id,
              amount: MathBN.mult(refund.raw_amount ?? refund.amount, -1),
              currency_code: refundPayment.currency_code ?? order.currency_code,
              reference_id: refund.id,
              reference: "refund",
            }
          })
        }
      )

      addOrderTransactionStep(orderTransactionData)
    })

    when({ needsCreditLine }, (data) => data.needsCreditLine).then(() => {
      const createRefundCreditLinesData = transform(
        {
          order,
          creditLineAmount,
          refundReason,
        },
        (data) => {
          return {
            order_id: data.order.id,
            amount: data.creditLineAmount,
            reference: data.refundReason?.label,
            referenceId: data.refundReason?.code,
          }
        }
      )
      createOrderRefundCreditLinesWorkflow.runAsStep({
        input: createRefundCreditLinesData,
      })
    })

    when({ isReplay }, ({ isReplay }) => !isReplay).then(() => {
      emitEventStep({
        eventName: PaymentEvents.REFUNDED,
        data: { id: payment.id },
      })
    })

    releaseOrderLock(orderLock)

    return new WorkflowResponse(payment)
  }
)
