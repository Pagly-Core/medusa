import { zodResolver } from "@hookform/resolvers/zod"
import { HttpTypes } from "@medusajs/types"
import {
  Button,
  CurrencyInput,
  Label,
  Select,
  Text,
  Textarea,
} from "@medusajs/ui"
import { BaseSyntheticEvent, useEffect, useMemo, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import * as zod from "zod"
import { Form } from "../../../../../components/common/form"
import { RouteDrawer } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useRefundPayment } from "../../../../../hooks/api"
import { currencies } from "../../../../../lib/data/currencies"
import { formatCurrency } from "../../../../../lib/format-currency"
import {
  getDecimalDigits,
  getLocaleAmount,
  getPlainAmount,
} from "../../../../../lib/money-amount-helpers"
import { getPaymentsFromOrder } from "../../../../../lib/orders"
import {
  CancelGives,
  getPaymentLeft,
  keptWords,
} from "../../../../../lib/order-cancel"
import { getRefundablePayments } from "../../../../../lib/payment"
import {
  OrderOwed,
  orderOwed,
  owesNothingYet,
} from "../../../../../lib/order-owed"
import { useDocumentDirection } from "../../../../../hooks/use-document-direction"
import { paymentMethodLabel } from "../../../../../lib/payment-method-label.ts"
import {
  ExtraRefundQuestion,
  useExtraRefund,
} from "../../../common/extra-refund"
import {
  getPaymentToRefund,
  overPaymentLeft,
} from "../../../common/payment-to-refund"

type CreateRefundFormProps = {
  order: HttpTypes.AdminOrder
  owed?: OrderOwed
  gives?: CancelGives
}

// Pagly: the amount must be above zero, said on the field rather than in the
// server's English toast (Pagly-Core/pagly-app#255), and no more than the
// payment has left.
const refundSchemaOf = (
  amountRequired: string,
  over: (amount: number) => string | undefined = () => undefined
) =>
  zod.object({
    amount: zod
      .object({
        value: zod.string().or(zod.number()),
        float: zod.number().or(zod.null()),
      })
      .superRefine(({ float }, ctx) => {
        const message = float && float > 0 ? over(float) : amountRequired

        if (message) {
          ctx.addIssue({ code: "custom", message })
        }
      }),
    note: zod.string().optional(),
  })

const CreateRefundSchema = refundSchemaOf("")

export const CreateRefundForm = ({
  order,
  owed,
  gives,
}: CreateRefundFormProps) => {
  const { t } = useTranslation()

  const [searchParams] = useSearchParams()
  const payments = getPaymentsFromOrder(order)
  // Pagly: only a payment of this order is fixed by the address; any other
  // id (a stale link) offers the order's payments instead of crashing.
  const linkedPaymentId = payments.find(
    (p) => p.id === searchParams.get("paymentId")
  )?.id
  const hasPaymentIdInSearchParams = !!linkedPaymentId
  const [paymentId, setPaymentId] = useState<string | undefined>(
    () => getPaymentToRefund(order, linkedPaymentId)?.id
  )
  const payment = payments.find((p) => p.id === paymentId)
  const paymentAmount = payment ? getPaymentLeft(payment, gives) : 0
  const refundable = getRefundablePayments(order)
  // Pagly: no request without a payment, which would post to
  // /admin/payments/undefined/refund (Pagly-Core/pagly-app#255).
  const [paymentMissing, setPaymentMissing] = useState(false)

  const currency = useMemo(
    () => currencies[order.currency_code.toUpperCase()],
    [order.currency_code]
  )

  const direction = useDocumentDirection()
  const decimalDigits = getDecimalDigits(order.currency_code)

  // Uses toLocaleString to match getStylizedAmount's rounding and keep the button and form in sync.
  // Pagly: "en-US" on purpose: this is CurrencyInput's raw value, which always
  // takes "." as the decimal mark (Number(value)); the input formats it to show.
  const getRoundedAmount = (amount: number) =>
    amount.toLocaleString("en-US", {
      minimumFractionDigits: decimalDigits,
      maximumFractionDigits: decimalDigits,
      useGrouping: false,
    })

  const { now } = orderOwed(order, owed)
  const kept = gives && keptWords(t, gives, order.currency_code)
  // Pagly: nor is an amount offered where a spent gift card leaves none.
  const isNothingOwed =
    owesNothingYet(order, owed) || (!!kept && !!payment && !paymentAmount)
  // Pagly: the amount somebody typed, or already pressed with, is never written over.
  const isTheirs = useRef(false)

  // Pagly: one whose answer was lost is already off what is left: the server
  // knows whether it went.
  const overLeft = (amount?: number | null) =>
    extra.isAgain ? undefined : overPaymentLeft(t, payment, amount, gives)

  const form = useForm<zod.infer<typeof CreateRefundSchema>>({
    defaultValues: {
      amount: isNothingOwed
        ? { value: "", float: null }
        : { value: getRoundedAmount(paymentAmount), float: paymentAmount },
    },
    resolver: zodResolver(
      refundSchemaOf(t("orders.payment.refundAmountRequired"), (amount) =>
        overLeft(amount)
      )
    ),
  })

  useEffect(() => {
    if (isTheirs.current) {
      return
    }

    const amount = now > 0 ? Math.min(now, paymentAmount) : paymentAmount

    form.setValue(
      "amount",
      isNothingOwed
        ? { value: "", float: null }
        : { value: getRoundedAmount(amount), float: amount },
      // Pagly: after a first Guardar, choosing the payment checks the amount
      // it brings again, or its old error stays.
      { shouldValidate: form.formState.isSubmitted }
    )
  }, [payment?.id || "", now, isNothingOwed])

  const { mutateAsync, isPending } = useRefundPayment(order.id, payment?.id!)
  const amount = form.watch("amount").float
  const extra = useExtraRefund(
    order,
    { kind: "refund", payment_id: payment?.id ?? null, amount: amount ?? 0 },
    gives
  )
  const over = overLeft(amount)

  const submitRefund = form.handleSubmit(async (data) => {
    if (!payment) {
      return
    }

    isTheirs.current = true

    await extra.send((sent) =>
      mutateAsync({ amount: data.amount.float!, note: data.note, ...sent })
    )
  })

  const paymentTrigger = useRef<HTMLButtonElement>(null)

  const handleSubmit = async (event?: BaseSyntheticEvent) => {
    setPaymentMissing(!payment)
    await submitRefund(event)
    // The first thing missing takes the focus, over the amount below it,
    // which the form library focuses in a timer of its own.
    if (!payment) {
      setTimeout(() => paymentTrigger.current?.focus())
    }
  }

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex size-full flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex-1 overflow-auto">
          <div className="flex flex-col gap-y-4">
            {kept && <Text size="small">{kept}</Text>}
            {!hasPaymentIdInSearchParams && (
              <Select
                dir={direction}
                value={paymentId}
                onValueChange={(value) => {
                  setPaymentMissing(false)
                  setPaymentId(value)
                }}
              >
                <Label className="txt-compact-small mb-[-6px] font-sans font-medium">
                  {t("orders.payment.selectPaymentToRefund")}
                </Label>

                <Select.Trigger ref={paymentTrigger}>
                  <Select.Value
                    placeholder={t("orders.payment.selectPaymentToRefund")}
                  />
                </Select.Trigger>

                <Select.Content>
                  {payments.map((payment) => {
                    return (
                      <Select.Item
                        value={payment!.id}
                        key={payment.id}
                        disabled={!refundable.includes(payment)}
                        className="flex items-center justify-center"
                      >
                        <span>
                          {getLocaleAmount(
                            payment.amount as number,
                            payment.currency_code
                          )}
                          {" - "}
                        </span>
                        <span>
                          {paymentMethodLabel(
                            t("orders.payment.manualProvider"),
                            payment.provider_id
                          )}
                        </span>
                        <span> - (#{payment.id.substring(23)})</span>
                      </Select.Item>
                    )
                  })}
                </Select.Content>
              </Select>
            )}
            {paymentMissing && (
              <Text size="small" leading="compact" className="text-ui-fg-error">
                {t("orders.payment.selectPaymentRequired")}
              </Text>
            )}
            {hasPaymentIdInSearchParams && (
              <div className="flex items-center">
                <span>
                  {getLocaleAmount(
                    payment!.amount as number,
                    payment!.currency_code
                  )}
                </span>
                <span>&nbsp;-&nbsp;</span>
                <span>(#{payment!.id.substring(23)})</span>
              </div>
            )}

            <Form.Field
              control={form.control}
              name="amount"
              render={({ field: { onChange, ...field } }) => {
                return (
                  <Form.Item>
                    <Form.Label>{t("fields.amount")}</Form.Label>

                    <Form.Control>
                      <CurrencyInput
                        {...field}
                        min={0}
                        placeholder={getPlainAmount(0, currency.code)}
                        decimalScale={currency.decimal_digits}
                        symbol={currency.symbol_native}
                        code={currency.code}
                        value={field.value.value}
                        onValueChange={(_value, _name, values) => {
                          const float = values?.float ?? null
                          isTheirs.current ||= float !== field.value.float
                          onChange({ value: values?.value ?? "", float })
                        }}
                        readOnly={isPending || extra.isReading}
                        autoFocus
                      />
                    </Form.Control>

                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />

            <Form.Field
              control={form.control}
              name={`note`}
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label>{t("fields.note")}</Form.Label>

                    <Form.Control>
                      <Textarea {...field} />
                    </Form.Control>

                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
          </div>
        </RouteDrawer.Body>

        <RouteDrawer.Footer className="flex-col items-stretch gap-y-3">
          {extra.notices.map((notice) => (
            <ExtraRefundQuestion key={notice}>{notice}</ExtraRefundQuestion>
          ))}
          {extra.question && (
            <ExtraRefundQuestion>
              {over ?? extra.question.message}
            </ExtraRefundQuestion>
          )}
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>

            <Button
              isLoading={isPending || extra.isReading}
              type="submit"
              variant="primary"
              size="small"
            >
              {extra.question && !over
                ? t("orders.payment.refundAnyway")
                : amount
                ? t("orders.payment.refundAmount", {
                    amount: formatCurrency(amount, order.currency_code),
                  })
                : t("orders.payment.refundAction")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
