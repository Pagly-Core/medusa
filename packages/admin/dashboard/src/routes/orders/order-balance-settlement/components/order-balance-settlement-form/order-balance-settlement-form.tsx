import { zodResolver } from "@hookform/resolvers/zod"
import { AdminOrder } from "@medusajs/types"
import {
  Button,
  clx,
  CurrencyInput,
  Divider,
  Label,
  RadioGroup,
  Select,
  Text,
  Textarea,
} from "@medusajs/ui"
import { BaseSyntheticEvent, useEffect, useMemo, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import * as zod from "zod"

import { Form } from "../../../../../components/common/form"
import { RouteDrawer } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import {
  useCreateOrderCreditLine,
  useRefundPayment,
} from "../../../../../hooks/api"
import { currencies } from "../../../../../lib/data/currencies"
import { formatCurrency } from "../../../../../lib/format-currency"
import { paymentMethodLabel } from "../../../../../lib/payment-method-label"
import {
  getLocaleAmount,
  getPlainAmount,
} from "../../../../../lib/money-amount-helpers"
import {
  OrderOwed,
  orderOwed,
  owesNothingYet,
} from "../../../../../lib/order-owed"
import { getPaymentsFromOrder } from "../../../../../lib/orders"
import {
  CancelGives,
  getPaymentLeft,
  keptWords,
} from "../../../../../lib/order-cancel"
import { getRefundablePayments } from "../../../../../lib/payment"
import {
  ExtraRefundQuestion,
  useExtraRefund,
} from "../../../common/extra-refund"
import {
  getPaymentToRefund,
  overCreditLeft,
  overPaymentLeft,
} from "../../../common/payment-to-refund"

const OrderBalanceSettlementSchema = zod.object({
  settlement_type: zod.enum(["credit_line", "refund"]),
  refund: zod
    .object({
      amount: zod.object({
        value: zod.string().or(zod.number()).optional(),
        float: zod.number().or(zod.null()),
      }),
      note: zod.string().optional(),
    })
    .optional(),
  credit_line: zod
    .object({
      amount: zod.object({
        value: zod.string().or(zod.number()).optional(),
        float: zod.number().or(zod.null()),
      }),
      note: zod.string().optional(),
    })
    .optional(),
})

// Pagly: the amount, of either kind, must be above zero, said on the field
// (Pagly-Core/pagly-app#255), and no more than can still go back.
const settlementSchemaOf = (
  amountRequired: string,
  over: (kind: "refund" | "credit_line", amount: number) => string | undefined
) =>
  OrderBalanceSettlementSchema.superRefine((data, ctx) => {
    const kind = data.settlement_type
    const float = data[kind]?.amount.float
    const message = !(float && float > 0)
      ? amountRequired
      : over(kind, float)

    if (message) {
      ctx.addIssue({ code: "custom", path: [kind, "amount"], message })
    }
  })

// Pagly: the button says what it does, with the amount once there is one.
const SUBMIT_WORDS = {
  refund: {
    plain: "orders.payment.refundAction",
    amount: "orders.payment.refundAmount",
    anyway: "orders.payment.refundAnyway",
  },
  credit_line: {
    plain: "orders.creditLines.give",
    amount: "orders.creditLines.giveAmount",
    anyway: "orders.creditLines.giveAnyway",
  },
} as const

export const OrderBalanceSettlementForm = ({
  order,
  owed,
  gives,
}: {
  order: AdminOrder
  owed?: OrderOwed
  gives?: CancelGives
}) => {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const paymentId = searchParams.get("paymentId")
  const payments = getPaymentsFromOrder(order)
  const refundable = getRefundablePayments(order)
  const { now, coming } = orderOwed(order, owed)
  const hasOutstandingAmount = now > 0
  const kept = gives && keptWords(t, gives, order.currency_code)
  const isNothingOwed = owesNothingYet(order, owed)
  // Pagly: the amounts somebody typed, or already pressed with, are never written over.
  const isTheirs = useRef({ refund: false, credit_line: false })
  const isRegisteredCustomer = !!order.customer?.has_account

  // Pagly: its id, so what is left of it follows the order when it is read again.
  const [activePaymentId, setActivePaymentId] = useState(
    () => getPaymentToRefund(order, paymentId)?.id
  )
  const activePayment = payments.find(({ id }) => id === activePaymentId)

  const overLeft = (
    kind: "refund" | "credit_line",
    amount?: number | null
  ) => {
    // Pagly: one whose answer was lost is already off what is left: the server
    // knows whether it went.
    if (extra.isAgain) {
      return undefined
    }

    return kind === "refund"
      ? overPaymentLeft(t, activePayment, amount, gives)
      : overCreditLeft(t, order.currency_code, gives, amount)
  }

  const form = useForm<zod.infer<typeof OrderBalanceSettlementSchema>>({
    defaultValues: {
      settlement_type: "refund",
      refund: {
        amount: {
          value: "",
          float: null,
        },
      },
      credit_line: {
        amount: {
          value: "",
          float: null,
        },
      },
    },
    resolver: zodResolver(
      settlementSchemaOf(t("orders.payment.refundAmountRequired"), overLeft)
    ),
  })
  // Pagly: no refund without a payment, which would post to
  // /admin/payments/undefined/refund (Pagly-Core/pagly-app#255).
  const [paymentMissing, setPaymentMissing] = useState(false)

  const { mutateAsync: createCreditLine, isPending: isCreditLinePending } =
    useCreateOrderCreditLine(order.id)

  const { mutateAsync: createRefund, isPending: isRefundPending } =
    useRefundPayment(order.id, activePayment?.id!)

  const settlementType = form.watch("settlement_type")
  // Pagly: once chosen it stays, though what is owed is read again meanwhile.
  const canSettleWithCreditLine =
    (hasOutstandingAmount || coming > 0 || settlementType === "credit_line") &&
    isRegisteredCustomer
  const amount = form.watch(`${settlementType}.amount`)?.float
  const words = SUBMIT_WORDS[settlementType]
  const extra = useExtraRefund(
    order,
    [
      settlementType,
      settlementType === "refund" && activePayment?.id,
      amount,
    ].join(" ")
  )
  const over = overLeft(settlementType, amount)

  const submitSettlement = form.handleSubmit(async (data) => {
    if (data.settlement_type === "credit_line") {
      if (!canSettleWithCreditLine || data.credit_line?.amount.float === null) {
        return
      }
      isTheirs.current.credit_line = true

      await extra.send(
        (confirm) =>
          createCreditLine({
            amount: data.credit_line!.amount.float! * -1,
            reference: "refund",
            reference_id: order.id,
            confirm,
          }),
        t("orders.creditLines.createCreditLineSuccess"),
        "orders.refundClosed.notGiven"
      )
    }

    if (data.settlement_type === "refund") {
      if (!activePayment || data.refund?.amount.float === null) {
        return
      }
      isTheirs.current.refund = true

      await extra.send(
        (confirm) =>
          createRefund({
            amount: data.refund!.amount!.float!,
            note: data.refund!.note,
            confirm,
          }),
        t("orders.payment.refundPaymentSuccess", {
          amount: formatCurrency(
            data.refund!.amount!.float!,
            order.currency_code!
          ),
        }),
        "orders.refundClosed.notRefunded"
      )
    }
  })

  const paymentTrigger = useRef<HTMLButtonElement>(null)

  const handleSubmit = async (event?: BaseSyntheticEvent) => {
    const missing =
      form.getValues("settlement_type") === "refund" && !activePayment
    setPaymentMissing(missing)
    await submitSettlement(event)
    // The first thing missing takes the focus, over the amount below it,
    // which the form library focuses in a timer of its own.
    if (missing) {
      setTimeout(() => paymentTrigger.current?.focus())
    }
  }

  const currency = useMemo(
    () => currencies[order.currency_code.toUpperCase()],
    [order.currency_code]
  )

  useEffect(() => {
    if (isTheirs.current[settlementType]) {
      return
    }

    form.clearErrors()

    // Pagly: nor is an amount offered where a spent gift card leaves none.
    const toAmount = (value: number) =>
      isNothingOwed || (!!kept && !value)
        ? { value: "", float: null }
        : { value: value.toFixed(currency.decimal_digits), float: value }

    if (settlementType === "refund") {
      const paymentAmount = activePayment
        ? getPaymentLeft(activePayment, gives)
        : 0

      form.setValue(
        "refund.amount",
        toAmount(
          hasOutstandingAmount ? Math.min(now, paymentAmount) : paymentAmount
        )
      )
    }

    if (settlementType === "credit_line") {
      form.setValue("credit_line.amount", toAmount(now))
    }
  }, [
    settlementType,
    activePayment,
    now,
    hasOutstandingAmount,
    isNothingOwed,
    gives,
    kept,
    form,
    currency,
  ])

  const creditLineDescription = canSettleWithCreditLine
    ? "orders.balanceSettlement.settlementTypes.creditLineDescription"
    : isRegisteredCustomer
    ? "orders.balanceSettlement.settlementTypes.creditLineNoOutstandingAmountDescription"
    : "orders.balanceSettlement.settlementTypes.creditLineGuestDescription"

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex size-full flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex-1 overflow-auto">
          <div className="flex flex-col gap-y-4">
            {kept && <Text size="small">{kept}</Text>}
            <div className="flex flex-col gap-y-4">
              <Label className="txt-compact-small font-sans font-medium">
                {t("orders.balanceSettlement.settlementType")}
              </Label>

              <RadioGroup
                className="flex flex-col gap-y-3"
                value={settlementType}
                onValueChange={(value: "credit_line" | "refund") =>
                  form.setValue("settlement_type", value)
                }
              >
                <RadioGroup.ChoiceBox
                  value={"refund"}
                  description={t(
                    "orders.balanceSettlement.settlementTypes.paymentMethodDescription"
                  )}
                  label={t(
                    "orders.balanceSettlement.settlementTypes.paymentMethod"
                  )}
                  className={clx("basis-1/2")}
                />

                <RadioGroup.ChoiceBox
                  value={"credit_line"}
                  disabled={!canSettleWithCreditLine}
                  description={t(creditLineDescription)}
                  label={t(
                    "orders.balanceSettlement.settlementTypes.creditLine"
                  )}
                  className={clx("basis-1/2")}
                />
              </RadioGroup>
            </div>

            <Divider />

            {settlementType === "refund" && (
              <>
                <div className="flex flex-col gap-y-4">
                  <Select
                    defaultValue={activePayment?.id}
                    onValueChange={(value) => {
                      setPaymentMissing(false)
                      setActivePaymentId(value)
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
                            <span> - ({payment.id.replace("pay_", "")})</span>
                          </Select.Item>
                        )
                      })}
                    </Select.Content>
                  </Select>
                  {paymentMissing && (
                    <Text
                      size="small"
                      leading="compact"
                      className="text-ui-fg-error"
                    >
                      {t("orders.payment.selectPaymentRequired")}
                    </Text>
                  )}
                </div>

                <Form.Field
                  control={form.control}
                  name="refund.amount"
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
                            value={field.value?.value}
                            onValueChange={(_value, _name, values) => {
                              const float = values?.float ?? null
                              isTheirs.current.refund ||=
                                float !== field.value?.float
                              onChange({ value: values?.value ?? "", float })
                            }}
                            readOnly={isRefundPending}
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
                  name={`refund.note`}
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
              </>
            )}

            {settlementType === "credit_line" && (
              <>
                <Form.Field
                  control={form.control}
                  name="credit_line.amount"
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
                            value={field.value?.value}
                            onValueChange={(_value, _name, values) => {
                              const float = values?.float ?? null
                              isTheirs.current.credit_line ||=
                                float !== field.value?.float
                              onChange({ value: values?.value ?? "", float })
                            }}
                            readOnly={isCreditLinePending}
                            autoFocus
                          />
                        </Form.Control>

                        <Form.ErrorMessage />
                      </Form.Item>
                    )
                  }}
                />
              </>
            )}
          </div>
        </RouteDrawer.Body>

        <RouteDrawer.Footer className="flex-col items-stretch gap-y-3">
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
              isLoading={isCreditLinePending || isRefundPending}
              type="submit"
              variant="primary"
              size="small"
            >
              {extra.question && !over
                ? t(words.anyway)
                : amount
                ? t(words.amount, {
                    amount: formatCurrency(amount, order.currency_code),
                  })
                : t(words.plain)}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
