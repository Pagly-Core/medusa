import { zodResolver } from "@hookform/resolvers/zod"
import { HttpTypes } from "@medusajs/types"
import {
  Button,
  CurrencyInput,
  Label,
  Select,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { BaseSyntheticEvent, useEffect, useMemo, useRef, useState } from "react"
import { formatValue } from "react-currency-input-field"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import * as zod from "zod"
import { Form } from "../../../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useRefundPayment } from "../../../../../hooks/api"
import { currencies } from "../../../../../lib/data/currencies"
import { formatCurrency } from "../../../../../lib/format-currency"
import {
  getDecimalDigits,
  getLocaleAmount,
} from "../../../../../lib/money-amount-helpers"
import { getPaymentsFromOrder } from "../../../../../lib/orders"
import { OrderOwed, orderOwed } from "../../../../../lib/order-owed"
import { useDocumentDirection } from "../../../../../hooks/use-document-direction"
import { formatProvider } from "../../../../../lib/format-provider.ts"
import {
  ExtraRefundQuestion,
  useExtraRefund,
} from "../../../common/extra-refund"

type CreateRefundFormProps = {
  order: HttpTypes.AdminOrder
  owed?: OrderOwed
}

// Pagly: the amount must be above zero, said on the field rather than in the
// server's English toast (Pagly-Core/pagly-app#255).
const refundSchemaOf = (amountRequired: string) =>
  zod.object({
    amount: zod
      .object({
        value: zod.string().or(zod.number()),
        float: zod.number().or(zod.null()),
      })
      .refine(({ float }) => typeof float === "number" && float > 0, {
        message: amountRequired,
      }),
    note: zod.string().optional(),
  })

const CreateRefundSchema = refundSchemaOf("")

export const CreateRefundForm = ({ order, owed }: CreateRefundFormProps) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()

  const [searchParams] = useSearchParams()
  const payments = getPaymentsFromOrder(order)
  // Pagly: only a payment of this order is fixed by the address; any other
  // id (a stale link) offers the order's payments instead of crashing.
  const linkedPaymentId = payments.find(
    (p) => p.id === searchParams.get("paymentId")
  )?.id
  const hasPaymentIdInSearchParams = !!linkedPaymentId
  const [paymentId, setPaymentId] = useState<string | undefined>(
    linkedPaymentId
  )
  const payment = payments.find((p) => p.id === paymentId)
  const paymentAmount = payment?.amount || 0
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

  const { now, coming } = orderOwed(order, owed)
  // Pagly: nothing is owed until a return comes in, so nothing is offered:
  // the amount is the one typed.
  const isOnItsWay = !now && coming > 0

  const form = useForm<zod.infer<typeof CreateRefundSchema>>({
    defaultValues: {
      amount: isOnItsWay
        ? { value: "", float: null }
        : { value: getRoundedAmount(paymentAmount), float: paymentAmount },
    },
    resolver: zodResolver(
      refundSchemaOf(t("orders.payment.refundAmountRequired"))
    ),
  })

  useEffect(() => {
    if (isOnItsWay) {
      return
    }

    const paymentAmount = (payment?.amount || 0) as number
    const amount = now > 0 ? Math.min(now, paymentAmount) : paymentAmount

    form.setValue(
      "amount",
      { value: getRoundedAmount(amount), float: amount },
      // Pagly: after a first Guardar, choosing the payment checks the amount
      // it brings again, or its old error stays.
      { shouldValidate: form.formState.isSubmitted }
    )
  }, [payment?.id || ""])

  const { mutateAsync, isPending } = useRefundPayment(order.id, payment?.id!)
  const extra = useExtraRefund(`${payment?.id} ${form.watch("amount").float}`)

  const submitRefund = form.handleSubmit(async (data) => {
    if (!payment) {
      return
    }

    await mutateAsync(
      {
        amount: data.amount.float!,
        note: data.note,
        confirm: extra.question?.confirm,
      },
      {
        onSuccess: () => {
          toast.success(
            t("orders.payment.refundPaymentSuccess", {
              amount: formatCurrency(
                data.amount.float!,
                payment?.currency_code!
              ),
            })
          )

          handleSuccess()
        },
        onError: (error) => {
          if (!extra.ask(error)) {
            toast.error(error.message)
          }
        },
      }
    ).catch(() => undefined) // said by onError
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
                    const totalRefunded =
                      payment.refunds?.reduce(
                        (acc, next) => next.amount + acc,
                        0
                      ) || 0

                    return (
                      <Select.Item
                        value={payment!.id}
                        key={payment.id}
                        disabled={
                          !!payment.canceled_at ||
                          totalRefunded >= payment.amount
                        }
                        className="flex items-center justify-center"
                      >
                        <span>
                          {getLocaleAmount(
                            payment.amount as number,
                            payment.currency_code
                          )}
                          {" - "}
                        </span>
                        <span>{formatProvider(payment.provider_id)}</span>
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
              rules={{
                required: true,
                min: 0,
                max: paymentAmount,
              }}
              render={({ field: { onChange, ...field } }) => {
                return (
                  <Form.Item>
                    <Form.Label>{t("fields.amount")}</Form.Label>

                    <Form.Control>
                      <CurrencyInput
                        {...field}
                        min={0}
                        placeholder={formatValue({
                          value: "0",
                          decimalScale: currency.decimal_digits,
                        })}
                        decimalScale={currency.decimal_digits}
                        symbol={currency.symbol_native}
                        code={currency.code}
                        value={field.value.value}
                        onValueChange={(_value, _name, values) =>
                          onChange({
                            value: values?.value ?? "",
                            float: values?.float ?? null,
                          })
                        }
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
          {extra.question && (
            <ExtraRefundQuestion>{extra.question.message}</ExtraRefundQuestion>
          )}
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>

            <Button
              isLoading={isPending}
              type="submit"
              variant="primary"
              size="small"
            >
              {t(
                extra.question ? "orders.payment.refundAnyway" : "actions.save"
              )}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
