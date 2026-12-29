import { XMark } from "@medusajs/icons"
import {
  clx,
  currencyDecimals,
  currencySigns,
  Hint,
  IconButton,
  isUnread,
  LocaleNumberInput,
  Text,
  useNumberHint,
} from "@medusajs/ui"
import { KeyboardEvent, ReactNode, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { getNativeSymbol } from "../../../../../lib/money-amount-helpers"
import { ProductPageFacts } from "../../use-product-page-facts"
import { VariantCard } from "../../use-variant-draft"
import { DraftRow, setCells, skipRow } from "../../variant-draft"
import { FIELD } from "./variant-options"

/** A variant being made: on a phone its three fields go side by side under its name. */
export const NEW_ROW =
  "grid items-start gap-x-2 gap-y-1.5 bg-[#f6f7fe] px-5 py-3 dark:bg-ui-bg-component grid-cols-3 [grid-template-areas:'name_name_act'_'price_stock_sku'] md:items-center md:gap-x-5 md:py-2 md:grid-cols-[18px_minmax(0,1fr)_120px_120px_120px_28px] md:[grid-template-areas:'check_name_sku_price_stock_act']"

/** The next row's same field, as in a spreadsheet. */
const goDown = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== "Enter") return
  e.preventDefault()
  const field = e.currentTarget
  const all = [
    ...(field
      .closest('[data-part="variants-card"]')
      ?.querySelectorAll<HTMLInputElement>(
        `[data-cell="${field.dataset.cell}"]`
      ) ?? []),
  ]
  all[all.indexOf(field) + 1]?.focus()
}

const FieldCell = ({
  area,
  label,
  error,
  children,
}: {
  area: string
  /** Over the field on a phone, where no column says what it is. */
  label: string
  error?: ReactNode
  children: ReactNode
}) => (
  <div className="min-w-0" style={{ gridArea: area }}>
    <Text
      size="xsmall"
      aria-hidden
      className="text-ui-fg-subtle mb-0.5 truncate md:hidden"
    >
      {label}
    </Text>
    {children}
    {error}
  </div>
)

const NumberCell = ({
  area,
  cell,
  label,
  name,
  value,
  onValue,
  placeholder,
  decimals,
  signs,
  symbol,
  error,
}: {
  area: string
  /** Which field Enter goes on to in the next row. */
  cell?: "price" | "stock"
  label: string
  name: string
  value: string
  onValue: (value: string) => void
  placeholder: string
  decimals: number
  signs?: string[]
  symbol?: string
  error?: string
}) => {
  const id = useId()
  const { field, hint, problem } = useNumberHint({
    "aria-describedby": error ? id : undefined,
  })

  return (
    <FieldCell
      area={area}
      label={label}
      error={
        hint ??
        (error && (
          <Hint id={id} role="alert" variant="error">
            {error}
          </Hint>
        ))
      }
    >
      <div className="relative">
        {symbol && value !== "" && (
          <span
            aria-hidden
            className="txt-compact-small text-ui-fg-muted pointer-events-none absolute inset-y-0 start-2 flex items-center"
          >
            {symbol}
          </span>
        )}
        <LocaleNumberInput
          {...field}
          data-cell={cell}
          aria-label={name}
          aria-invalid={!!error || !!problem || undefined}
          placeholder={placeholder}
          decimalsLimit={decimals}
          signs={signs}
          min={0}
          value={value}
          onValueChange={(next) => onValue(next ?? "")}
          onKeyDown={goDown}
          className={clx(
            FIELD,
            "w-full text-right tabular-nums",
            symbol && "ps-6"
          )}
        />
      </div>
    </FieldCell>
  )
}

const usePriceField = ({ currency, currencyDisplay }: ProductPageFacts) => {
  const symbol = currencyDisplay
    ? currency.toUpperCase()
    : getNativeSymbol(currency)
  return {
    decimals: currencyDecimals(currency),
    signs: currencySigns(currency, symbol),
    // Only a short one fits beside the amount.
    symbol: symbol.length <= 2 ? symbol : undefined,
  }
}

export const NewVariantRow = ({
  card,
  row,
  name,
  fullName,
  isChild,
}: {
  card: VariantCard
  row: DraftRow
  /** What it is called inside its group, and by itself. */
  name: string
  fullName: string
  isChild?: boolean
}) => {
  const { t } = useTranslation()
  const { draft, problems, takenSku } = card
  const skuId = useId()
  const price = usePriceField(card.page)
  const set = (cells: Parameters<typeof setCells>[2]) =>
    card.change(setCells(draft, [row.key], cells))
  const skuError = problems?.skus.includes(row.key)
    ? t("products.page.variants.skuRepeated")
    : takenSku && row.sku.trim() === takenSku
    ? t("products.page.variants.skuTaken")
    : undefined

  return (
    <div data-part="new-variant" className={NEW_ROW}>
      <div
        className={clx(
          "flex min-w-0 items-center self-center",
          isChild && "md:ps-[46px]"
        )}
        style={{ gridArea: "name" }}
      >
        <Text size="small" leading="compact" className="truncate">
          {name}
        </Text>
      </div>
      <FieldCell
        area="sku"
        label={t("products.page.variants.sku")}
        error={
          skuError && (
            <Hint id={skuId} role="alert" variant="error">
              {skuError}
            </Hint>
          )
        }
      >
        <input
          data-cell="sku"
          className={clx(FIELD, "w-full font-mono")}
          autoComplete="off"
          spellCheck={false}
          aria-label={t("products.page.variants.skuOf", { name: fullName })}
          aria-invalid={!!skuError || undefined}
          aria-describedby={skuError ? skuId : undefined}
          placeholder={t("products.page.variants.sku")}
          value={row.sku}
          onChange={(e) => set({ sku: e.target.value })}
          onKeyDown={goDown}
        />
      </FieldCell>
      <NumberCell
        {...price}
        area="price"
        cell="price"
        label={t("products.page.variants.price")}
        name={t("products.page.variants.priceOf", { name: fullName })}
        value={row.price}
        onValue={(value) => set({ price: value })}
        placeholder={price.symbol ?? "0"}
        error={
          problems?.prices.includes(row.key) && !isUnread(row.price)
            ? t("products.page.variants.priceMissing")
            : undefined
        }
      />
      {row.counted ? (
        <NumberCell
          area="stock"
          cell="stock"
          label={t("products.page.variants.stock")}
          name={t("products.page.variants.stockOf", { name: fullName })}
          value={row.stock}
          onValue={(value) => set({ stock: value })}
          placeholder="0"
          decimals={0}
        />
      ) : (
        <Text
          size="small"
          leading="compact"
          className="text-ui-fg-muted self-center text-right"
          style={{ gridArea: "stock" }}
        >
          {t("products.page.variants.untracked")}
        </Text>
      )}
      <div className="justify-self-end" style={{ gridArea: "act" }}>
        <IconButton
          type="button"
          size="small"
          variant="transparent"
          className="size-11 md:size-7"
          aria-label={t("products.page.variants.skip", { name: fullName })}
          onClick={() => card.change(skipRow(draft, row.key))}
        >
          <XMark />
        </IconButton>
      </div>
    </div>
  )
}

/** One price and one number of units for every new variant of a group. */
export const GroupFields = ({
  card,
  rows,
  name,
}: {
  card: VariantCard
  rows: DraftRow[]
  name: string
}) => {
  const { t } = useTranslation()
  const [all, setAll] = useState({ price: "", stock: "" })
  const price = usePriceField(card.page)
  const fill = (cells: Partial<typeof all>) => {
    setAll({ ...all, ...cells })
    const [value] = Object.values(cells)
    // Cleared, it clears them: a price left behind would be saved.
    if (value !== undefined && !isUnread(value)) {
      card.change(
        setCells(
          card.draft,
          rows.map(({ key }) => key),
          cells
        )
      )
    }
  }

  return (
    <>
      <NumberCell
        {...price}
        area="price"
        label={t("products.page.variants.priceAll")}
        name={t("products.page.variants.priceOfAll", { name })}
        value={all.price}
        onValue={(value) => fill({ price: value })}
        placeholder={t("products.page.variants.all")}
      />
      {rows.some(({ counted }) => counted) && (
        <NumberCell
          area="stock"
          label={t("products.page.variants.stockAll")}
          name={t("products.page.variants.stockOfAll", { name })}
          value={all.stock}
          onValue={(value) => fill({ stock: value })}
          placeholder={t("products.page.variants.all")}
          decimals={0}
        />
      )}
    </>
  )
}
