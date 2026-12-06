import { Input, Label, Switch, Text } from "@medusajs/ui"
import { ChangeEvent, useId } from "react"
import {
  Control,
  FieldPath,
  FieldValues,
  UseFormClearErrors,
  UseFormSetError,
  useController,
} from "react-hook-form"
import { useTranslation } from "react-i18next"

import {
  DeliveryEstimateFormValues,
  deliveryEstimateProblems,
} from "../../../../../lib/delivery-estimate"

const FIELDS = "stockLocations.shippingOptions.fields.delivery"

/**
 * Pagly: puts the delivery time's problems on its fields. True when there
 * are none, so the form can go on.
 */
export const checkDeliveryEstimate = (
  values: DeliveryEstimateFormValues,
  setError: UseFormSetError<any>
): boolean => {
  const problems = Object.entries(deliveryEstimateProblems(values))
  problems.forEach(([field, message], index) =>
    setError(field, { type: "custom", message }, { shouldFocus: index === 0 })
  )
  return problems.length === 0
}

const FieldError = ({ message }: { message?: string }) => {
  const { t } = useTranslation()
  return message ? (
    <Text size="small" leading="compact" className="text-ui-fg-error">
      {t(message as any)}
    </Text>
  ) : null
}

/**
 * Pagly: "Tiempo de entrega", the business days an option takes ("1 a 3
 * días hábiles") and the time an order has to be placed by to count that
 * day. Labels only; the checkout turns them into days ("Llega el
 * miércoles").
 */
export const DeliveryEstimateFields = <TFieldValues extends FieldValues>({
  control,
  clearErrors,
}: {
  control: Control<TFieldValues>
  clearErrors: UseFormClearErrors<TFieldValues>
}) => {
  const { t } = useTranslation()
  const id = useId()
  const min = useController({
    control,
    name: "delivery_min_days" as FieldPath<TFieldValues>,
  })
  const max = useController({
    control,
    name: "delivery_max_days" as FieldPath<TFieldValues>,
  })
  const cutoff = useController({
    control,
    name: "delivery_cutoff" as FieldPath<TFieldValues>,
  })
  const saturday = useController({
    control,
    name: "delivery_saturday" as FieldPath<TFieldValues>,
  })
  const daysError =
    min.fieldState.error?.message ?? max.fieldState.error?.message
  // The days are checked together ("the last no earlier than the first"): either one changing clears both.
  const dayChange =
    (field: typeof min.field) => (event: ChangeEvent<HTMLInputElement>) => {
      clearErrors([
        "delivery_min_days",
        "delivery_max_days",
      ] as FieldPath<TFieldValues>[])
      field.onChange(event)
    }

  return (
    <div
      className="flex flex-col gap-y-4"
      data-testid="delivery-estimate-fields"
    >
      <div className="flex flex-col gap-y-2">
        <Label size="small" weight="plus" id={`${id}-days`}>
          {t(`${FIELDS}.label`)}
        </Label>
        <div
          role="group"
          aria-labelledby={`${id}-days`}
          className="flex items-center gap-x-2"
        >
          <Input
            {...min.field}
            onChange={dayChange(min.field)}
            value={min.field.value ?? ""}
            aria-label={t(`${FIELDS}.from`)}
            aria-invalid={!!min.fieldState.error}
            inputMode="numeric"
            autoComplete="off"
            className="w-16 text-center"
          />
          <Text size="small" className="text-ui-fg-subtle">
            {t(`${FIELDS}.to`)}
          </Text>
          <Input
            {...max.field}
            onChange={dayChange(max.field)}
            value={max.field.value ?? ""}
            aria-label={t(`${FIELDS}.until`)}
            aria-invalid={!!max.fieldState.error}
            inputMode="numeric"
            autoComplete="off"
            className="w-16 text-center"
          />
          <Text size="small" className="text-ui-fg-subtle">
            {t(`${FIELDS}.businessDays`)}
          </Text>
        </div>
        <FieldError message={daysError} />
      </div>
      <div className="flex flex-col gap-y-2">
        <Label size="small" weight="plus" htmlFor={`${id}-cutoff`}>
          {t(`${FIELDS}.cutoff`)}
        </Label>
        <Input
          {...cutoff.field}
          value={cutoff.field.value ?? ""}
          id={`${id}-cutoff`}
          placeholder="14:00"
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={!!cutoff.fieldState.error}
          className="w-32"
        />
        <FieldError message={cutoff.fieldState.error?.message} />
      </div>
      <div className="flex items-center gap-x-2">
        <Switch
          id={`${id}-saturday`}
          checked={!!saturday.field.value}
          onCheckedChange={saturday.field.onChange}
        />
        <Label size="small" weight="plus" htmlFor={`${id}-saturday`}>
          {t(`${FIELDS}.saturday`)}
        </Label>
      </div>
    </div>
  )
}
