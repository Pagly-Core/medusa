import {
  Buildings,
  Component,
  CurrencyDollar,
  GlobeEurope,
  PencilSquare,
  Plus,
  Trash,
  TriangleRightMini,
  XMark,
} from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import {
  Button,
  Checkbox,
  clx,
  Container,
  currencyDecimals,
  currencySigns,
  Heading,
  IconButton,
  Input,
  isUnread,
  LocaleNumberInput,
  Select,
  Text,
  toast,
  useNumberHint,
  usePrompt,
} from "@medusajs/ui"
import { ReactNode, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate } from "react-router-dom"

import { ActionMenu } from "../../../../../components/common/action-menu"
import {
  StatusBadge,
  TagBadge,
} from "../../../../../components/common/status-badge"
import {
  useDeleteVariantLazy,
  useUpdateProductVariant,
} from "../../../../../hooks/api/products"
import { isColourOption } from "../../../../../lib/colour-swatches"
import { LOW_STOCK } from "../../../../../lib/stock-levels"
import { getVariantTitle } from "../../../../../lib/default-names"
import { watchEarlyKeys } from "../../../../../lib/scan"
import { getNativeSymbol } from "../../../../../lib/money-amount-helpers"
import { useFeatureFlag } from "../../../../../providers/feature-flag-provider"
import {
  FactVariant,
  SalePrice,
  VariantCode,
  groupsStartOpen,
  isCovered,
  isOutOfStock,
  isTracked,
  priceRange,
  readAmount,
  realOptions,
  shopperPrice,
  variantCodes,
  variantName,
  variantPrice,
} from "../../product-facts"
import { ProductPageFacts } from "../../use-product-page-facts"
import { inOrder, useVariantDraft, VariantCard } from "../../use-variant-draft"
import {
  addOption,
  DraftRow,
  fillMissing,
  missingCombinations,
} from "../../variant-draft"
import { GroupFields, NEW_ROW, NewVariantRow } from "./new-variant-row"
import { VariantOptions } from "./variant-options"
import { Swatch } from "./variant-swatch"

type Props = {
  product: HttpTypes.AdminProduct
  facts: ProductPageFacts
}

/** A row's cells by area: one line on a wide screen, name/SKU over price/stock on a phone. */
/** Past this many variants, the card offers a search by name or SKU. */
const SEARCH_FROM = 20

const ROW =
  "grid items-center gap-x-5 px-5 py-2.5 grid-cols-[18px_minmax(0,1fr)_auto_28px] [grid-template-areas:'check_name_price_act'_'check_sku_stock_act'] md:grid-cols-[18px_minmax(0,1fr)_120px_120px_120px_28px] md:[grid-template-areas:'check_name_sku_price_stock_act']"

/**
 * Pagly: Variantes y precios. The options sit over the rows they make, each
 * row says its price and its stock, and with two options or more the rows
 * group by the first one. A product in one version shows its price, stock,
 * SKU and barcode as rows instead.
 *
 * With the plugin's save (lib/variant-edits) the options take values where
 * they are and their variants join as rows with fields. Without it the card
 * links to core's own forms.
 */
export const ProductVariantSection = ({ product, facts }: Props) => (
  <VariantsCard key={product.id} product={product} facts={facts} />
)

const VariantsCard = (live: Props) => {
  const card = useVariantDraft(live)
  const SaveSection = card.edits?.SaveSection
  const isOne = !card.draft.options.length && card.page.variants.length <= 1

  return (
    <>
      {SaveSection && (
        <SaveSection
          dirty={card.isDirty}
          onSave={card.save}
          onDiscard={card.reset}
        />
      )}
      {isOne ? (
        <OneVersion
          product={card.product}
          facts={card.page}
          onAddOptions={
            card.edits ? () => card.change(addOption(card.draft)) : undefined
          }
        />
      ) : (
        <Variants card={card} />
      )}
    </>
  )
}

const Variants = ({ card }: { card: VariantCard }) => {
  const { t } = useTranslation()
  const [query, setQuery] = useState("")
  const [groupBy, setGroupBy] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // The groups opened or closed by hand; the others start as they do.
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map())
  const {
    product,
    page: facts,
    variants,
    joining,
    rows,
    problems,
    takenSku,
  } = card
  const options = realOptions(product)

  // A search that is on can always be cleared.
  const searchable = variants.length > SEARCH_FROM || query !== ""
  const needle = query.trim().toLowerCase()
  const shown = needle
    ? variants.filter((variant) =>
        [variantName(product, variant), variant.sku ?? ""].some((text) =>
          text.toLowerCase().includes(needle)
        )
      )
    : variants
  const by = options.find((o) => o.id === groupBy) ?? options[0]
  // What is being typed shows whatever the search says.
  const listed = card.isDirty
    ? inOrder(card.draft, [...shown, ...joining])
    : shown
  const groups = groupVariantsBy(product, listed, by?.id)
  const missing = card.edits
    ? missingCombinations(card.draft, card.facts).length
    : 0
  const isMarked = ({ id }: FactVariant) =>
    !!problems &&
    (problems.prices.includes(id) ||
      problems.stocks.includes(id) ||
      problems.skus.includes(id))
  // Only the offers that change what the shopper pays for one of these
  // variants, each named once.
  const offers = [
    ...new Map(
      variants.flatMap((variant) => {
        const sale = facts.sales.get(variant.id)
        return sale && shopperPrice(variant, facts.currency, facts.sales)?.offer
          ? [[sale.offer, sale] as const]
          : []
      })
    ).values(),
  ]
  const total = variants
    .filter(isTracked)
    .reduce((sum, v) => sum + Math.max(0, v.inventory_quantity ?? 0), 0)

  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
      return next
    })
  const allIds = shown.map((v) => v.id)
  const allState = checkState(allIds, selected)
  // Only what the search shows: a hidden selection is never deleted.
  const picked = [...selected].filter((id) => allIds.includes(id))

  return (
    <Container
      data-part="variants-card"
      className="divide-y overflow-hidden p-0"
      aria-busy={card.isSaving || undefined}
      // React 18 has no type for it, and only an empty text turns it on.
      {...(card.isSaving ? { inert: "" } : {})}
    >
      <div className="flex flex-col gap-y-3 p-5">
        <CardHeadingRow
          title={t("products.page.variants.title")}
          facts={[
            t("products.variantCount", { count: variants.length }),
            t("products.page.variants.inStock", { count: total }),
          ]}
          tools={
            <>
              {options.length > 1 && (
                <div className="flex items-center gap-x-2.5">
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("products.page.variants.groupBy")}
                  </Text>
                  <div className="flex items-center gap-[3px] rounded-lg bg-[#f4f4f4] p-[3px]">
                    {options.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={option.id === by?.id}
                        onClick={() => setGroupBy(option.id)}
                        className={clx(
                          "txt-compact-small-plus h-[30px] rounded-md px-2.5",
                          option.id === by?.id
                            ? "bg-ui-bg-base text-ui-fg-base"
                            : "text-ui-fg-subtle hover:text-ui-fg-base"
                        )}
                      >
                        {option.title.trim() ||
                          t("products.page.variants.option")}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <CardTools
                product={product}
                label={t("products.page.variants.editPrices")}
                editing={
                  card.edits && {
                    isOn: card.isEditing,
                    onToggle: () => card.setIsEditing(!card.isEditing),
                  }
                }
              />
            </>
          }
        />
        {card.edits ? (
          <VariantOptions card={card} />
        ) : (
          <div
            data-part="variant-options"
            className="flex flex-wrap items-center gap-x-6 gap-y-2"
          >
            {options.map((option) => (
              <div
                key={option.id}
                className="flex flex-wrap items-center gap-1.5"
              >
                <Text size="small" leading="compact" weight="plus">
                  {`${option.title}:`}
                </Text>
                {(option.values ?? []).map((v, i) => (
                  <TagBadge
                    key={`${v.value}-${i}`}
                    className="gap-x-[5px] bg-white"
                  >
                    {isColourOption(option.title) && v.value && (
                      <Swatch colours={[v.value]} />
                    )}
                    {v.value}
                  </TagBadge>
                ))}
              </div>
            ))}
          </div>
        )}
        {offers.length > 0 && <SaleNote offers={offers} />}
        {card.stock.places.length > 0 && <StockPlaceRow card={card} />}
        {searchable && (
          <Input
            type="search"
            size="small"
            className="max-md:text-[16px] md:max-w-[280px]"
            aria-label={t("products.page.variants.search")}
            placeholder={t("products.page.variants.search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>
      {picked.length > 0 ? (
        <BulkBar
          product={product}
          selected={picked}
          onClear={() => setSelected(new Set())}
          allState={allState}
          onAll={(on) => toggle(allIds, on)}
        />
      ) : (
        <div
          className={clx(
            ROW,
            "text-ui-fg-subtle dark:bg-ui-bg-component hidden bg-[#f9f9f9] md:grid"
          )}
        >
          <Cell area="check">
            <Checkbox
              aria-label={t("products.page.variants.selectAll")}
              checked={allState}
              onCheckedChange={(on) => toggle(allIds, !!on)}
            />
          </Cell>
          <HeadCell area="name">
            {t("products.page.variants.columns.variant")}
          </HeadCell>
          <HeadCell area="sku">
            {t("products.page.variants.columns.sku")}
          </HeadCell>
          <HeadCell area="price" end>
            {t("products.page.variants.columns.price")}
          </HeadCell>
          <HeadCell area="stock" end>
            {t("products.page.variants.columns.stock")}
          </HeadCell>
        </div>
      )}
      <div className="divide-y">
        {groups
          ? groups.map((group) => {
              const key = `${by?.id}-${group.value}-${needle}`
              const news = group.variants.filter(({ id }) => rows.has(id))
              // A field to be put right is never hidden in a closed group.
              const isOpen =
                news.some(
                  (v) =>
                    isMarked(v) || (!!takenSku && v.sku?.trim() === takenSku)
                ) ||
                (opened.get(key) ??
                  (!!needle ||
                    news.length > 0 ||
                    groupsStartOpen(variants) ||
                    group === groups[0]))
              return (
                <VariantGroup
                  key={key}
                  card={card}
                  by={by!}
                  value={group.value}
                  variants={group.variants}
                  open={isOpen}
                  onOpen={(on) => setOpened(new Map(opened).set(key, on))}
                  selected={selected}
                  onToggle={toggle}
                />
              )
            })
          : listed.map((variant) => {
              const row = rows.get(variant.id)
              const name = variantName(product, variant)
              return row ? (
                <NewVariantRow
                  key={row.key}
                  card={card}
                  row={row}
                  name={name}
                  fullName={name}
                />
              ) : (
                <VariantRow
                  key={variant.id}
                  product={product}
                  facts={facts}
                  variant={variant}
                  selected={selected.has(variant.id)}
                  onToggle={(on) => toggle([variant.id], on)}
                />
              )
            })}
      </div>
      {card.edits ? (
        missing > 0 && (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 px-5 py-3">
            <Text size="small" className="text-ui-fg-subtle">
              {t("products.page.variants.missing", { count: missing })}
            </Text>
            <button
              type="button"
              onClick={() => card.change(fillMissing(card.draft, card.facts))}
              className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover min-h-10 md:min-h-0"
            >
              {t("products.page.variants.addMissing")}
            </button>
          </div>
        )
      ) : (
        <div className="px-5 py-3">
          <Link
            to="variants/create"
            className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover inline-flex items-center gap-x-1.5"
          >
            <Plus />
            {t("products.page.variants.addVariants")}
          </Link>
        </div>
      )}
    </Container>
  )
}

/** Where the new units go, in a store that sells from several places. */
const StockPlaceRow = ({ card }: { card: VariantCard }) => {
  const { t } = useTranslation()
  const { places, place, pick } = card.stock
  const label = t("products.page.variants.stockPlace")

  return (
    <div
      data-part="stock-place"
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1"
    >
      <Text size="small" weight="plus">
        {label}
      </Text>
      <Select value={place} onValueChange={pick}>
        <Select.Trigger
          aria-label={label}
          className="h-11 w-full text-[16px] md:h-[30px] md:w-[220px] md:text-[13px] [&>span]:truncate"
        >
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          {places.map(({ id, name }) => (
            <Select.Item key={id} value={id}>
              {name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  )
}

/** Whether every, some or none of these ids is selected, as a checkbox says it. */
export const checkState = (
  ids: string[],
  selected: Set<string>
): boolean | "indeterminate" => {
  const on = ids.filter((id) => selected.has(id)).length
  return on === 0 ? false : on === ids.length ? true : "indeterminate"
}

/** The variants grouped by one option's value, in the option's order; null below two options. */
export const groupVariantsBy = (
  product: HttpTypes.AdminProduct,
  variants: FactVariant[],
  optionId: string | undefined
) => {
  const options = realOptions(product)
  if (options.length < 2 || !optionId) {
    return null
  }
  const option = options.find((o) => o.id === optionId)
  const order = (option?.values ?? []).map((v) => v.value)
  const groups = new Map<string, FactVariant[]>()
  for (const variant of variants) {
    const value =
      variant.options?.find((o) => o.option_id === optionId)?.value ?? ""
    groups.set(value, [...(groups.get(value) ?? []), variant])
  }
  return [...groups]
    .sort(([a], [b]) => {
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib)
    })
    .map(([value, list]) => ({ value, variants: list }))
}

const CardHeadingRow = ({
  title,
  facts,
  tools,
}: {
  title: string
  facts: string[]
  tools: ReactNode
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Heading level="h2">{title}</Heading>
      <Text
        size="small"
        className="text-ui-fg-subtle flex items-center gap-x-1.5 tabular-nums"
      >
        {facts.map((fact, i) => (
          <span key={i} className="flex items-center gap-x-1.5">
            {i > 0 && (
              <span
                aria-hidden
                className="bg-ui-fg-muted size-0.5 rounded-full"
              />
            )}
            {fact}
          </span>
        ))}
      </Text>
    </div>
    <div className="flex items-center gap-x-3">{tools}</div>
  </div>
)

const BulkBar = ({
  product,
  selected,
  onClear,
  allState,
  onAll,
}: {
  product: HttpTypes.AdminProduct
  selected: string[]
  onClear: () => void
  allState: boolean | "indeterminate"
  onAll: (on: boolean) => void
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const { mutateAsync } = useDeleteVariantLazy(product.id)

  const remove = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("products.page.variants.deleteSelected", {
        count: selected.length,
      }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })
    if (!res) return
    try {
      for (const variantId of selected) {
        await mutateAsync({ variantId })
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
    onClear()
  }

  return (
    <div
      data-part="variant-bulk-bar"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-[rgba(83,113,233,0.15)] px-5 py-3"
    >
      <Checkbox
        aria-label={t("products.page.variants.selectAll")}
        checked={allState}
        onCheckedChange={(on) => onAll(!!on)}
      />
      <Text size="small" weight="plus">
        {t("products.page.variants.selected", { count: selected.length })}
      </Text>
      <div className="txt-compact-small-plus flex items-center divide-x divide-[rgba(83,113,233,0.3)] text-[#5371e9]">
        <Link to="prices" className="px-3 first:ps-0 hover:underline">
          {t("products.page.variants.bulk.price")}
        </Link>
        <Link to="stock" className="px-3 hover:underline">
          {t("products.page.variants.bulk.stock")}
        </Link>
        <button
          type="button"
          onClick={remove}
          aria-label={t("actions.delete")}
          className="text-ui-fg-error px-3"
        >
          <Trash />
        </button>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="txt-compact-small-plus text-ui-fg-subtle hover:text-ui-fg-base ms-auto flex items-center gap-x-1"
      >
        <XMark />
        {t("products.page.variants.bulk.clear")}
      </button>
    </div>
  )
}

const HeadCell = ({
  area,
  end,
  children,
}: {
  area: string
  end?: boolean
  children: ReactNode
}) => (
  <Text
    size="small"
    leading="compact"
    weight="plus"
    className={clx(end && "text-right")}
    style={{ gridArea: area }}
  >
    {children}
  </Text>
)

const Cell = ({
  area,
  end,
  className,
  children,
}: {
  area: string
  end?: boolean
  className?: string
  children: ReactNode
}) => (
  <div
    className={clx("min-w-0", end && "text-right", className)}
    style={{ gridArea: area }}
  >
    {children}
  </div>
)

const CardTools = ({
  product,
  label,
  editing,
}: {
  product: HttpTypes.AdminProduct
  label: string
  /** With the options changed on the card, the pencil is theirs. */
  editing?: { isOn: boolean; onToggle: () => void }
}) => {
  const { t } = useTranslation()
  const isTranslationsEnabled = useFeatureFlag("translation")

  return (
    <div className="flex items-center gap-x-1">
      {editing ? (
        <IconButton
          type="button"
          size="small"
          variant="transparent"
          aria-label={t("products.page.variants.editOptions")}
          aria-pressed={editing.isOn}
          onClick={editing.onToggle}
          className={clx(editing.isOn && "bg-[#eef1fd] text-[#3f5bd0]")}
        >
          <PencilSquare />
        </IconButton>
      ) : (
        <IconButton size="small" variant="transparent" asChild>
          <Link to="prices" aria-label={label}>
            <PencilSquare />
          </Link>
        </IconButton>
      )}
      <ActionMenu
        groups={[
          {
            actions: [
              ...(editing
                ? [{ label, to: "prices", icon: <CurrencyDollar /> }]
                : []),
              {
                label: t("inventory.stock.action"),
                to: "stock",
                icon: <Buildings />,
              },
              ...(editing
                ? []
                : [
                    {
                      label: t("products.page.variants.addVariant"),
                      to: "variants/create",
                      icon: <Plus />,
                    },
                  ]),
              {
                label: editing
                  ? t("products.page.variants.options")
                  : t("products.page.variants.editOptions"),
                to: "options/manage",
                icon: <Component />,
              },
              ...(isTranslationsEnabled
                ? [
                    {
                      label: t("translations.actions.manage"),
                      to: `/settings/translations/edit?reference=product_variant&reference_id=${product.id}`,
                      icon: <GlobeEurope />,
                    },
                  ]
                : []),
            ],
          },
        ]}
      />
    </div>
  )
}

/** The running offers on this product, each named once; the date when there's one offer with an end. */
const SaleNote = ({ offers }: { offers: SalePrice[] }) => {
  const { t, i18n } = useTranslation()
  const { ListFormat } = Intl as unknown as {
    ListFormat: new (locale: string, options: { type: "conjunction" }) => {
      format: (items: string[]) => string
    }
  }
  const name = new ListFormat(i18n.language, { type: "conjunction" }).format(
    offers.map((offer) => offer.offer)
  )
  const endsAt = offers.length === 1 ? offers[0].ends_at : null
  const date = endsAt
    ? new Intl.DateTimeFormat(i18n.language, {
        day: "numeric",
        month: "short",
      }).format(new Date(endsAt))
    : null

  return (
    <Text
      size="small"
      leading="compact"
      className="text-ui-fg-subtle flex flex-wrap items-center gap-x-1.5"
    >
      <span aria-hidden className="bg-ui-tag-green-icon size-1.5 rounded-sm" />
      <span>
        {date
          ? t("products.page.variants.saleUntil", { name, date })
          : t("products.page.variants.sale", { name })}
      </span>
      <Link
        to="/price-lists"
        className="text-ui-fg-base underline underline-offset-2"
      >
        {t("products.page.variants.seeOffers")}
      </Link>
    </Text>
  )
}

const usePrice = (facts: ProductPageFacts) => {
  const money = (amount: number) => readAmount(amount, facts)

  return (variant: FactVariant): ReactNode => {
    const price = shopperPrice(variant, facts.currency, facts.sales)

    if (!price) {
      return null
    }

    if (price.was !== undefined) {
      return (
        <>
          <span>{money(price.amount)}</span>{" "}
          <s className="text-ui-fg-muted">{money(price.was)}</s>
        </>
      )
    }

    return money(price.amount)
  }
}

const StockText = ({
  facts,
  variant,
}: {
  facts: ProductPageFacts
  variant: FactVariant
}) => {
  const { t } = useTranslation()
  const quantity = variant.inventory_quantity ?? 0

  if (!isTracked(variant)) {
    return (
      <span className="text-ui-fg-muted">
        {t("products.page.variants.untracked")}
      </span>
    )
  }
  if (quantity > 0) {
    return (
      <span className="inline-flex items-center justify-end gap-x-2">
        {quantity <= LOW_STOCK && (
          <StatusBadge tone="amber">
            {t("products.page.variants.lowStock")}
          </StatusBadge>
        )}
        <span>{quantity}</span>
      </span>
    )
  }
  if (facts.cover && isCovered(variant, facts.cover)) {
    return <Dotted tone="green">{facts.cover.row}</Dotted>
  }
  if (variant.allow_backorder) {
    return (
      <span className="text-ui-fg-subtle">
        {t("products.page.variants.backorder")}
      </span>
    )
  }
  return <Dotted tone="orange">{t("products.page.variants.outOfStock")}</Dotted>
}

const Dotted = ({
  tone,
  children,
}: {
  tone: "orange" | "green"
  children: ReactNode
}) => (
  <span className="inline-flex items-center gap-x-1.5">
    <span
      aria-hidden
      className={clx(
        "size-1.5 shrink-0 rounded-sm",
        tone === "orange" ? "bg-ui-tag-orange-icon" : "bg-ui-tag-green-icon"
      )}
    />
    <span>{children}</span>
  </span>
)

const VariantRow = ({
  product,
  facts,
  variant,
  child,
  selected,
  onToggle,
  colour,
}: {
  product: HttpTypes.AdminProduct
  facts: ProductPageFacts
  variant: FactVariant
  child?: string
  selected: boolean
  onToggle: (on: boolean) => void
  /** A child row's own colour, when the rows group by another option. */
  colour?: string | null
}) => {
  const { t } = useTranslation()
  const price = usePrice(facts)(variant)
  const name = child ?? variantName(product, variant)

  return (
    <div className={clx(ROW, selected && "bg-[#f5f6fe]")}>
      <Cell area="check">
        <Checkbox
          aria-label={name}
          checked={selected}
          onCheckedChange={(on) => onToggle(!!on)}
        />
      </Cell>
      <Cell
        area="name"
        className={clx(
          "flex items-center gap-x-2.5",
          child && (colour ? "md:ps-[18px]" : "ps-3 md:ps-[46px]")
        )}
      >
        {colour && <Swatch colours={[colour]} size="large" />}
        <Text
          size="small"
          leading="compact"
          weight={child ? "regular" : "plus"}
          className="md:truncate"
        >
          {name}
        </Text>
      </Cell>
      <Cell area="sku" className={clx(child && "ps-3 md:ps-0")}>
        <Text
          size="small"
          leading="compact"
          className="text-ui-fg-subtle truncate font-mono"
        >
          {variant.sku || "—"}
        </Text>
      </Cell>
      <Cell area="price" end>
        <Text
          size="small"
          leading="compact"
          weight="plus"
          className="tabular-nums"
        >
          {price ?? (
            <span className="text-ui-fg-muted font-normal">
              {t("products.page.variants.noPrice")}
            </span>
          )}
        </Text>
      </Cell>
      <Cell area="stock" end>
        <Text
          size="small"
          leading="compact"
          weight="plus"
          className="tabular-nums"
        >
          <StockText facts={facts} variant={variant} />
        </Text>
      </Cell>
      <Cell area="act">
        <VariantMenu product={product} variant={variant} />
      </Cell>
    </div>
  )
}

const VariantGroup = ({
  card,
  by,
  value,
  variants,
  open,
  onOpen,
  selected,
  onToggle,
}: {
  card: VariantCard
  by: { id: string; title: string }
  value: string
  /** The saved ones and the new ones, in order. */
  variants: FactVariant[]
  open: boolean
  onOpen: (on: boolean) => void
  selected: Set<string>
  onToggle: (ids: string[], on: boolean) => void
}) => {
  const { t } = useTranslation()
  const { product, page: facts, rows } = card
  const news = variants
    .map(({ id }) => rows.get(id))
    .filter((row): row is DraftRow => !!row)
  // Not the ones being typed: their offer's price is not known yet.
  const listed = variants.filter((v) => !rows.has(v.id))
  // The search may hide the ones it has: it is not new for that.
  const saved = listed.length
    ? listed
    : card.variants.filter((v) =>
        v.options?.some((o) => o.option_id === by.id && o.value === value)
      )
  const isNew = !saved.length
  const range = priceRange(
    saved.map(
      (v) => shopperPrice(v, facts.currency, facts.sales)?.amount ?? null
    )
  )
  const money = (amount: number) => readAmount(amount, facts)
  const tracked = saved.filter(isTracked)
  const total = tracked.reduce(
    (sum, v) => sum + Math.max(0, v.inventory_quantity ?? 0),
    0
  )
  const colourOption = realOptions(product).find((o) => isColourOption(o.title))
  // The group's own colour, or every colour in it when grouped by another option.
  const colours =
    colourOption?.id === by.id
      ? [value]
      : colourOption
      ? [
          ...new Set(
            variants
              .map(
                (v) =>
                  v.options?.find((o) => o.option_id === colourOption.id)?.value
              )
              .filter((c): c is string => !!c)
          ),
        ]
      : []
  const rest = (v: FactVariant) =>
    variantName(product, {
      ...v,
      options: (v.options ?? []).filter((o) => o.option_id !== by.id),
    })
  const ids = listed.map((v) => v.id)
  const out = saved.filter(
    (v) => isOutOfStock(v) && !isCovered(v, facts.cover)
  ).length

  return (
    <>
      <div
        className={clx(
          isNew
            ? clx(
                NEW_ROW,
                news.length > 1
                  ? "[grid-template-areas:'name_name_name'_'price_stock_stock']"
                  : "[grid-template-areas:'name_name_name']"
              )
            : clx(ROW, "hover:bg-ui-bg-subtle-hover"),
          !!ids.length && checkState(ids, selected) === true && "bg-[#f5f6fe]"
        )}
      >
        {ids.length > 0 && (
          <Cell area="check">
            <Checkbox
              aria-label={value}
              checked={checkState(ids, selected)}
              onCheckedChange={(on) => onToggle(ids, !!on)}
            />
          </Cell>
        )}
        <Cell area="name">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => onOpen(!open)}
            className="focus-visible:shadow-borders-focus flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded outline-none md:flex-nowrap"
          >
            <TriangleRightMini
              className={clx(
                "text-ui-fg-muted shrink-0 transition-transform",
                open && "rotate-90"
              )}
            />
            <Swatch colours={colours} size="large" />
            <Text
              size="small"
              leading="compact"
              weight="plus"
              className="truncate"
            >
              {value}
            </Text>
            <Text
              size="small"
              leading="compact"
              className="text-ui-fg-muted whitespace-nowrap"
            >
              {"· "}
              {t("products.page.variants.groupCount", {
                count: variants.length,
              })}
            </Text>
            {news.length > 0 && (
              <StatusBadge tone="blue" dot={false}>
                {isNew
                  ? t("products.page.variants.new")
                  : t("products.page.variants.newCount", {
                      count: news.length,
                    })}
              </StatusBadge>
            )}
          </button>
        </Cell>
        {isNew ? (
          news.length > 1 && (
            <GroupFields card={card} rows={news} name={value} />
          )
        ) : (
          <>
            <Cell area="price" end>
              <Text
                size="small"
                leading="compact"
                weight="plus"
                className="tabular-nums"
              >
                {range && facts.currency ? (
                  range.min === range.max ? (
                    money(range.min)
                  ) : (
                    t("products.page.summary.range", {
                      min: money(range.min),
                      max: money(range.max),
                    })
                  )
                ) : (
                  <span className="text-ui-fg-muted font-normal">
                    {t("products.page.variants.noPrice")}
                  </span>
                )}
              </Text>
            </Cell>
            <Cell area="stock" end>
              <Text
                size="small"
                leading="compact"
                weight="plus"
                className="tabular-nums"
              >
                {tracked.length ? (
                  total
                ) : (
                  <span className="text-ui-fg-muted font-normal">
                    {t("products.page.variants.untracked")}
                  </span>
                )}
              </Text>
              {out > 0 && (
                <Text
                  size="xsmall"
                  leading="compact"
                  className="text-ui-fg-subtle"
                >
                  {t("products.page.variants.someOut", { count: out })}
                </Text>
              )}
            </Cell>
          </>
        )}
      </div>
      {open &&
        variants.map((variant) => {
          const row = rows.get(variant.id)
          return row ? (
            <NewVariantRow
              key={row.key}
              card={card}
              row={row}
              name={rest(variant)}
              fullName={variantName(product, variant)}
              isChild
            />
          ) : (
            <VariantRow
              key={variant.id}
              product={product}
              facts={facts}
              variant={variant}
              child={rest(variant)}
              selected={selected.has(variant.id)}
              onToggle={(on) => onToggle([variant.id], on)}
              colour={
                colourOption && colourOption.id !== by.id
                  ? variant.options?.find(
                      (o) => o.option_id === colourOption.id
                    )?.value
                  : null
              }
            />
          )
        })}
    </>
  )
}

const VariantMenu = ({
  product,
  variant,
}: {
  product: HttpTypes.AdminProduct
  variant: FactVariant
}) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const prompt = usePrompt()
  const isTranslationsEnabled = useFeatureFlag("translation")
  const { mutateAsync } = useDeleteVariantLazy(product.id)
  const items = (
    (variant as { inventory_items?: { inventory?: { id: string } }[] })
      .inventory_items ?? []
  )
    .map((i) => i.inventory?.id)
    .filter((id): id is string => !!id)

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("products.deleteVariantWarning", {
        // Pagly: a product's one version is named after the product.
        title: getVariantTitle(variant.title, product.title),
      }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (res) {
      await mutateAsync({ variantId: variant.id })
    }
  }

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              label: t("actions.edit"),
              icon: <PencilSquare />,
              onClick: () => navigate(`edit-variant?variant_id=${variant.id}`),
            },
            ...(isTranslationsEnabled
              ? [
                  {
                    label: t("translations.actions.manage"),
                    icon: <GlobeEurope />,
                    onClick: () =>
                      navigate(
                        `/settings/translations/edit?reference=product_variant&reference_id=${variant.id}`
                      ),
                  },
                ]
              : []),
            ...(items.length === 1
              ? [
                  {
                    label: t(
                      "products.variant.inventory.actions.inventoryItems"
                    ),
                    icon: <Buildings />,
                    onClick: () => navigate(`/inventory/${items[0]}`),
                  },
                ]
              : items.length > 1
              ? [
                  {
                    label: t("products.variant.inventory.actions.inventoryKit"),
                    icon: <Component />,
                    onClick: () =>
                      navigate(
                        `/inventory?${new URLSearchParams({
                          id: items.join(","),
                        }).toString()}`
                      ),
                  },
                ]
              : []),
          ],
        },
        {
          actions: [
            {
              label: t("actions.delete"),
              icon: <Trash />,
              onClick: handleDelete,
            },
          ],
        },
      ]}
    />
  )
}

/** A product in one version: its price, stock, SKU and barcode, and a way to add options. */
const OneVersion = ({
  product,
  facts,
  onAddOptions,
}: Props & {
  /** Undefined while they are added in core's own form. */
  onAddOptions?: () => void
}) => {
  const { t } = useTranslation()
  const variant = facts.variants[0]

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-x-3 p-5">
        <Heading level="h2">{t("products.page.variants.titleOne")}</Heading>
        <CardTools
          product={product}
          label={t("products.page.variants.editPrice")}
        />
      </div>
      {variant && (
        <PriceField product={product} facts={facts} variant={variant} />
      )}
      <FactRow
        stacked={!!variant && isTracked(variant)}
        label={t("products.page.variants.stock")}
        action={
          variant && isTracked(variant) ? (
            <Button size="small" variant="secondary" asChild>
              <Link to="stock">
                {t("products.page.blockers.noStock.action")}
              </Link>
            </Button>
          ) : undefined
        }
      >
        {variant ? <StockLine facts={facts} variant={variant} /> : null}
      </FactRow>
      <FactRow
        label={t("products.page.variants.sku")}
        action={
          variant && (
            <EditCodePencil
              variant={variant}
              field="sku"
              label={t("products.page.variants.editSku")}
            />
          )
        }
      >
        <span className="break-words font-mono">{variant?.sku || "—"}</span>
      </FactRow>
      <FactRow
        label={t("fields.barcode")}
        action={
          variant && (
            <EditCodePencil
              variant={variant}
              field="barcode"
              label={t("products.page.variants.editBarcode")}
            />
          )
        }
      >
        <Codes codes={variantCodes(variant)} />
      </FactRow>
      <FactRow
        stacked
        label={t("products.page.variants.variants")}
        action={
          onAddOptions ? (
            <Button
              size="small"
              variant="secondary"
              type="button"
              onClick={onAddOptions}
            >
              {t("products.page.variants.addOptions")}
            </Button>
          ) : (
            <Button size="small" variant="secondary" asChild>
              <Link to="options/manage">
                {t("products.page.variants.addOptions")}
              </Link>
            </Button>
          )
        }
      >
        <span className="text-ui-fg-muted">
          {t("products.page.variants.oneVersionHint")}
        </span>
      </FactRow>
    </Container>
  )
}

/** Opens the row's one value to edit. */
const EditCodePencil = ({
  variant,
  field,
  label,
}: {
  variant: FactVariant
  field: "sku" | "barcode"
  label: string
}) => (
  <IconButton size="small" asChild>
    <Link
      to={`variant-code?variant_id=${variant.id}&field=${field}`}
      onClick={watchEarlyKeys}
      aria-label={label}
    >
      <PencilSquare />
    </Link>
  </IconButton>
)

/** The barcode; with several different codes, each one, and which is the EAN or the UPC. */
const Codes = ({ codes }: { codes: VariantCode[] }) => {
  const { t } = useTranslation()

  if (codes.length <= 1) {
    return (
      <span className="break-words font-mono">{codes[0]?.code ?? "—"}</span>
    )
  }

  return (
    <ul className="flex flex-col gap-y-1.5">
      {codes.map(({ field, code }) => (
        // On a phone the code goes under its name: an EAN doesn't fit beside it.
        <li key={field} className="flex flex-col md:flex-row md:gap-x-1.5">
          {field !== "barcode" && (
            <span className="text-ui-fg-muted">{t(`fields.${field}`)} </span>
          )}
          <span className="min-w-0 break-words font-mono">{code}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * The one version's price, typed in place: saved when the field is left or
 * Enter is pressed, and only when it changed. Sale prices stay in Ofertas.
 */
const PriceField = ({
  product,
  facts,
  variant,
}: {
  product: HttpTypes.AdminProduct
  facts: ProductPageFacts
  variant: FactVariant
}) => {
  const { t } = useTranslation()
  const current = variantPrice(variant, facts.currency)
  const [value, setValue] = useState<string | null>(null)
  const { mutateAsync, isPending } = useUpdateProductVariant(
    product.id,
    variant.id
  )
  const { field, hint } = useNumberHint({})
  const symbol = facts.currencyDisplay
    ? facts.currency.toUpperCase()
    : facts.currency
    ? getNativeSymbol(facts.currency)
    : ""

  const save = async () => {
    if (value === null) return
    // Pagly: one that can't be read stays, says why, and isn't saved.
    if (isUnread(value)) return
    const amount = value === "" ? null : Number(value)
    if (!facts.currency || amount === null || amount === current) {
      setValue(null)
      return
    }
    const own = (variant.prices ?? []).filter(
      (p) =>
        p.currency_code?.toLowerCase() === facts.currency.toLowerCase() &&
        !Object.keys(p.rules ?? {}).length
    )[0] as { id?: string } | undefined
    await mutateAsync(
      {
        prices: [
          ...(variant.prices ?? [])
            .filter((p) => p !== own)
            .map((p: any) => ({
              id: p.id,
              amount: p.amount,
              currency_code: p.currency_code,
              rules: p.rules,
            })),
          {
            ...(own?.id ? { id: own.id } : {}),
            amount,
            currency_code: facts.currency,
          },
        ],
      },
      {
        onSuccess: () => toast.success(t("products.page.variants.priceSaved")),
        onError: (e) => toast.error(e.message),
      }
    )
    setValue(null)
  }

  return (
    <div className="px-5 py-[15px]">
      <label className="flex max-w-[260px] flex-col gap-y-1">
        <Text size="small" leading="compact" weight="plus">
          {t("products.page.variants.price")}
        </Text>
        <div className="focus-within:shadow-borders-focus flex h-10 items-center gap-x-2.5 rounded-md border border-[#e4e4e4] px-2.5">
          {symbol && (
            <span className="txt-compact-small-plus text-ui-fg-muted">
              {symbol}
            </span>
          )}
          <LocaleNumberInput
            {...field}
            decimalsLimit={currencyDecimals(facts.currency ?? "")}
            signs={currencySigns(facts.currency ?? "", symbol)}
            min={0}
            disabled={isPending || !facts.currency}
            value={value ?? current}
            placeholder={t("products.page.variants.noPrice")}
            onValueChange={(value) => setValue(value ?? "")}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur()
              if (e.key === "Escape") setValue(null)
            }}
            className="txt-compact-small min-w-0 flex-1 bg-transparent tabular-nums outline-none"
          />
        </div>
        {hint}
      </label>
    </div>
  )
}

/** "38 unidades" and how it stands: in stock, low or out. */
const StockLine = ({
  facts,
  variant,
}: {
  facts: ProductPageFacts
  variant: FactVariant
}) => {
  const { t } = useTranslation()
  const quantity = variant.inventory_quantity ?? 0
  if (!isTracked(variant)) {
    return <StockText facts={facts} variant={variant} />
  }
  return (
    <span className="flex items-center gap-x-2">
      <span>
        {t("products.page.variants.units", { count: Math.max(0, quantity) })}
      </span>
      {quantity <= 0 &&
      !(facts.cover && isCovered(variant, facts.cover)) &&
      !variant.allow_backorder ? (
        <StatusBadge tone="red">
          {t("products.page.variants.outOfStock")}
        </StatusBadge>
      ) : quantity > 0 && quantity <= LOW_STOCK ? (
        <StatusBadge tone="amber">
          {t("products.page.variants.lowStock")}
        </StatusBadge>
      ) : quantity > 0 ? (
        <StatusBadge tone="blue" dot={false}>
          {t("products.page.variants.stocked")}
        </StatusBadge>
      ) : null}
    </span>
  )
}

const FactRow = ({
  label,
  action,
  stacked,
  children,
}: {
  label: string
  action?: ReactNode
  /** On a phone, one under the other: the value has no room beside a named button. */
  stacked?: boolean
  children: ReactNode
}) => (
  <div
    className={clx(
      "grid items-center gap-x-4 px-5 py-[15px] md:grid-cols-[143px_minmax(0,1fr)_auto]",
      stacked ? "grid-cols-1 gap-y-2" : "grid-cols-[120px_minmax(0,1fr)_auto]"
    )}
  >
    <Text size="small" leading="compact" weight="plus">
      {label}
    </Text>
    <Text
      size="small"
      leading="compact"
      className="text-ui-fg-subtle tabular-nums"
      asChild
    >
      <div>{children}</div>
    </Text>
    <div>{action}</div>
  </div>
)
