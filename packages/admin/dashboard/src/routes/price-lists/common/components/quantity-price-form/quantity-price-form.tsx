// Pagly: numbers here go through the ui package's one reader (`readNumber`).
import { ComponentPropsWithoutRef, forwardRef, ReactNode } from "react"
import { Control, useWatch } from "react-hook-form"
import { Trans, useTranslation } from "react-i18next"
import { z } from "zod"
import {
  Badge,
  clx,
  CurrencyInput,
  Divider,
  LocaleNumberInput,
  Text,
  useNumberHint,
} from "@medusajs/ui"
import { CubeSolid } from "@medusajs/icons"
import { i18n } from "../../../../../components/utilities/i18n"
import { CurrencyInfo } from "../../../../../lib/data/currencies"
import { getPlainAmount } from "../../../../../lib/money-amount-helpers"
import { PriceListUpdateCurrencyPrice } from "../../schemas"
import { formatQuantityPrices } from "../../../common/utils"
import { Form } from "../../../../../components/common/form"
import { TieredPriceInput } from "../../../../../common/components/tiered-price-form/tiered-price-input"
import { TieredPriceForm } from "../../../../../common/components/tiered-price-form/tiered-price-form"

const QuantityPriceRuleSchema = z
  .object({
    amount: z.string().optional(),
    min_quantity: z.string().nullish(),
    max_quantity: z.string().nullish(),
    id: z.string().optional(),
  })
  .refine(
    (data) => {
      const min = data.min_quantity ? parseInt(data.min_quantity, 10) : null
      const max = data.max_quantity ? parseInt(data.max_quantity, 10) : null
      return min === null || max === null || min <= max
    },
    {
      message: i18n.t("priceLists.quantityPricing.errors.minGreaterThanMax"),
      path: ["min_quantity"],
    }
  )

const QuantityPriceFormSchema = z.object({
  prices: z.array(QuantityPriceRuleSchema),
})

type QuantityPriceFormSchemaType = z.infer<typeof QuantityPriceFormSchema>

interface QuantityPriceFormProps {
  info: {
    currency: CurrencyInfo
    name: string
    prices: PriceListUpdateCurrencyPrice[]
  }
  /** Pagly: what a price says beside the normal one for its units, if anything. */
  noteOf: (
    amount: unknown,
    quantity: string | null | undefined
  ) => string | undefined
  onClose: () => void
  onSave: (prices: PriceListUpdateCurrencyPrice[]) => void
}

const ConditionContainer = ({ children }: { children: ReactNode }) => (
  <div className="text-ui-fg-subtle txt-small flex flex-wrap items-center gap-1.5">
    {children}
  </div>
)

const QuantityConditionTrigger = ({
  index,
  control,
}: {
  index: number
  control: Control<QuantityPriceFormSchemaType>
}) => {
  const { t } = useTranslation()

  const minQuantity = useWatch({
    control,
    name: `prices.${index}.min_quantity`,
  })
  const maxQuantity = useWatch({
    control,
    name: `prices.${index}.max_quantity`,
  })

  const min = minQuantity || undefined
  const max = maxQuantity || undefined

  if (!min && !max) {
    return null
  }

  const attribute = t("priceLists.quantityPricing.attributes.quantity")

  if (min && !max) {
    return (
      <ConditionContainer>
        <Trans
          i18n={i18n}
          i18nKey="priceLists.quantityPricing.summaries.greaterThan"
          components={[
            <Badge size="2xsmall" key="attribute" />,
            <Badge size="2xsmall" key="min" />,
          ]}
          values={{ attribute, min }}
        />
      </ConditionContainer>
    )
  }

  if (!min && max) {
    return (
      <ConditionContainer>
        <Trans
          i18n={i18n}
          i18nKey="priceLists.quantityPricing.summaries.lessThan"
          components={[
            <Badge size="2xsmall" key="attribute" />,
            <Badge size="2xsmall" key="max" />,
          ]}
          values={{ attribute, max }}
        />
      </ConditionContainer>
    )
  }

  return (
    <ConditionContainer>
      <Trans
        i18n={i18n}
        i18nKey="priceLists.quantityPricing.summaries.range"
        components={[
          <Badge size="2xsmall" key="attribute" />,
          <Badge size="2xsmall" key="min" />,
          <Badge size="2xsmall" key="max" />,
        ]}
        values={{ attribute, min, max }}
      />
    </ConditionContainer>
  )
}

const QuantityInput = forwardRef<
  HTMLInputElement,
  ComponentPropsWithoutRef<typeof LocaleNumberInput>
>((props, ref) => {
  const { t } = useTranslation()
  const { problem, field, hint } = useNumberHint(props)

  return (
    <>
      <div
        className={clx(
          "bg-ui-bg-field-component hover:bg-ui-bg-field-component-hover focus-within:bg-ui-bg-field-component-hover shadow-buttons-neutral placeholder-ui-fg-muted text-ui-fg-base transition-fg focus-within:shadow-borders-interactive-with-active relative flex h-8 w-full items-center gap-x-1 overflow-hidden rounded-md",
          problem && "!shadow-borders-error"
        )}
      >
        <span className="flex w-fit min-w-[48px] items-center gap-x-1 border-r px-2 py-[9px]">
          <Text
            size="small"
            leading="compact"
            className="text-ui-fg-muted pointer-events-none select-none uppercase"
          >
            {t("priceLists.quantityPricing.rules.qty")}
          </Text>
        </span>
        <LocaleNumberInput
          className="h-full min-w-0 flex-1 appearance-none bg-transparent text-right text-sm outline-none disabled:cursor-not-allowed"
          ref={ref}
          decimalsLimit={0}
          min={1}
          {...props}
          {...field}
        />
        <span className="flex w-fit min-w-[32px] items-center justify-center border-l px-2 py-[9px] text-right">
          <CubeSolid className="text-ui-fg-muted" />
        </span>
      </div>
      {hint}
    </>
  )
})
QuantityInput.displayName = "QuantityInput"

const AmountNote = ({
  index,
  control,
  noteOf,
}: {
  index: number
  control: Control<QuantityPriceFormSchemaType>
  noteOf: QuantityPriceFormProps["noteOf"]
}) => {
  const [amount, quantity] = useWatch({
    control,
    name: [`prices.${index}.amount`, `prices.${index}.min_quantity`],
  })
  const note = noteOf(amount, quantity)

  return (
    <div role="status">
      {note && (
        <Text size="xsmall" className="text-ui-tag-orange-text">
          {note}
        </Text>
      )}
    </div>
  )
}

const QuantityConditionItem = ({
  index,
  control,
  currency,
  noteOf,
}: {
  index: number
  control: Control<QuantityPriceFormSchemaType>
  currency: CurrencyInfo
  noteOf: QuantityPriceFormProps["noteOf"]
}) => {
  const { t } = useTranslation()

  return (
    <>
      <Divider variant="dashed" />
      <Form.Field
        control={control}
        name={`prices.${index}.amount`}
        render={({ field: { value, onChange, ...props } }) => (
          <Form.Item>
            <div className="grid grid-cols-2 items-start gap-x-2 p-3">
              <div className="flex h-8 items-center">
                <Form.Label>
                  {t("priceLists.quantityPricing.rules.amount")}
                </Form.Label>
              </div>
              <div className="flex flex-col gap-y-1">
                <Form.Control>
                  <CurrencyInput
                    className="bg-ui-bg-field-component hover:bg-ui-bg-field-component-hover focus-visible:bg-ui-bg-field-component-hover"
                    placeholder={getPlainAmount(0, currency.code)}
                    decimalScale={currency.decimal_digits}
                    symbol={currency.symbol_native}
                    code={currency.code}
                    value={value}
                    onValueChange={(_value, _name, values) =>
                      onChange(values?.value ? values?.value : "")
                    }
                    autoFocus={false}
                    {...props}
                  />
                </Form.Control>
                <Form.ErrorMessage />
                <AmountNote index={index} control={control} noteOf={noteOf} />
              </div>
            </div>
          </Form.Item>
        )}
      />
      <Divider variant="dashed" />
      <Form.Field
        control={control}
        name={`prices.${index}.min_quantity`}
        render={({ field }) => (
          <TieredPriceInput
            field={field}
            label={t("priceLists.quantityPricing.rules.minQuantity")}
            toggleValues={{ active: "", inactive: null }}
            renderInput={({ field: { onChange, ...fieldProps }, value }) => (
              <QuantityInput
                {...fieldProps}
                value={value}
                onValueChange={(value) => onChange(value ?? "")}
              />
            )}
          />
        )}
      />
      <Divider variant="dashed" />
      <Form.Field
        control={control}
        name={`prices.${index}.max_quantity`}
        render={({ field }) => (
          <TieredPriceInput
            field={field}
            label={t("priceLists.quantityPricing.rules.maxQuantity")}
            toggleValues={{ active: "", inactive: null }}
            renderInput={({ field: { onChange, ...fieldProps }, value }) => (
              <QuantityInput
                {...fieldProps}
                value={value}
                onValueChange={(value) => onChange(value ?? "")}
              />
            )}
          />
        )}
      />
    </>
  )
}

export const QuantityPriceForm = ({
  info,
  noteOf,
  onClose,
  onSave,
}: QuantityPriceFormProps) => {
  const { t } = useTranslation()
  const { currency, name, prices: initialPrices } = info

  return (
    <TieredPriceForm
      schema={QuantityPriceFormSchema}
      initialValues={(Array.isArray(initialPrices) ? initialPrices : []).map(
        (p) => ({
          amount: p.amount?.toString() || "",
          min_quantity: p.min_quantity?.toString() ?? null,
          max_quantity: p.max_quantity?.toString() ?? null,
          id: p.id ?? undefined,
        })
      )}
      defaultRow={{ amount: "", min_quantity: "", max_quantity: null }}
      onSubmit={(values) => onSave(formatQuantityPrices(values.prices))}
      onClose={onClose}
      currency={currency}
      header={t("priceLists.quantityPricing.header", {
        name: name,
      })}
      description={t("priceLists.quantityPricing.description")}
      addPriceLabel={t("priceLists.quantityPricing.actions.addPrice")}
      fieldConfig={{
        min: "min_quantity",
        max: "max_quantity",
        minLabel: t("priceLists.quantityPricing.rules.minQuantity"),
        maxLabel: t("priceLists.quantityPricing.rules.maxQuantity"),
      }}
      renderConditionTrigger={(props) => (
        <QuantityConditionTrigger {...props} />
      )}
      renderConditionItem={(props) => (
        <QuantityConditionItem {...props} noteOf={noteOf} />
      )}
    />
  )
}
