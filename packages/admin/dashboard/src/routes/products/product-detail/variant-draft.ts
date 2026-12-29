import { isUnread, readNumber } from "@medusajs/ui"

import type { VariantChange } from "../../../lib/variant-edits"
import {
  FactProduct,
  FactVariant,
  isTracked,
  realOptions,
  variantPrice,
} from "./product-facts"

/**
 * Pagly: what is being changed on the variants card before it is saved: the
 * options' values, the variants they make and the ones that go. Pure, and
 * every function returns the same draft when nothing changes.
 */
export type DraftFacts = {
  product: FactProduct
  variants: FactVariant[]
  currency: string
}

export type DraftValue = {
  text: string
  /** A saved value's id, and the name it has. */
  id?: string
  was?: string
}
export type DraftOption = {
  id: string
  title: string
  values: DraftValue[]
  isNew?: true
}

/** A variant to be made. */
export type DraftRow = {
  key: string
  /** Its value of each option, by the option's id. */
  values: Record<string, string>
  /** The variant it is made like, and whether that one counts its units. */
  like: string
  counted: boolean
  price: string
  /** The price is its siblings', not typed, and the option that told them. */
  isPrefilled: boolean
  from?: string
  sku: string
  stock: string
}

export type VariantDraft = {
  options: DraftOption[]
  rows: DraftRow[]
  /** The saved values and variants that go. */
  goneValues: { option: string; id: string }[]
  goneVariants: string[]
  next: number
  /** The saved variants the rows were made from. */
  seen?: FactVariant[]
}

/** The most variants a product may have. */
export const MAX_VARIANTS = 1000

const nameKey = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    // The n with a tilde is a letter of its own; every other accent goes.
    .replace(/(n\u0303)|[\u0300-\u036f]/g, "$1")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim()
const sameName = (one: string, other: string) => nameKey(one) === nameKey(other)

/** A list typed or pasted in one go. "36,5" is one shoe size, not two. */
export const splitValues = (text: string): string[] =>
  text
    .replace(/(\d),5(?!\d)/g, "$1\u00015")
    .split(/[,;\n\r\t]/)
    .map((value) => value.replace(/\u0001/g, ",").trim())
    .filter(Boolean)

/** What of a list being typed is a value already, and what may still go on. */
export const typedValues = (text: string): { done: string; rest: string } => {
  // "36," and "36,5" may be one shoe size: the next key says.
  const at = Math.max(
    ...[...text.matchAll(/[,;\n\r\t]/g)].map(({ index = 0 }) =>
      /\d$/.test(text.slice(0, index)) && /^,5?$/.test(text.slice(index))
        ? -1
        : index
    ),
    -1
  )
  return at < 0
    ? { done: "", rest: text }
    : { done: text.slice(0, at), rest: text.slice(at + 1).trimStart() }
}

const NUMBER = /^\d+([.,]\d+)?$/
/**
 * Sizes as numbers, only to put them in order. "1.000" is a thousand, as in
 * the rest of the admin, unless another of them has decimals after the same
 * mark: beside "0.750" it is one. The save orders them by this same rule.
 */
const sizesOf = (texts: string[]) => {
  const readings = texts.map((text) => ({
    text,
    mark: /[.,]/.exec(text)?.[0],
    reading: readNumber(text, { decimals: Infinity }),
  }))
  const decimalMarks = readings.flatMap(({ mark, reading }) =>
    mark && reading.kind === "number" ? [mark] : []
  )
  return new Map(
    readings.map(({ text, mark, reading }) => {
      if (reading.kind === "refused" && reading.why === "unclear") {
        const [whole, decimal] = reading.readings
        return [text, Number(decimalMarks.includes(mark!) ? decimal : whole)]
      }
      return [text, reading.kind === "number" ? Number(reading.value) : NaN]
    })
  )
}

export const startDraft = ({
  product,
}: Pick<DraftFacts, "product">): VariantDraft => ({
  options: realOptions(product).map((option) => ({
    id: option.id,
    title: option.title,
    values: (
      (option.values ?? []) as { id?: string; value?: string | null }[]
    ).flatMap(({ id, value }) =>
      value ? [{ id, text: value, was: value }] : []
    ),
  })),
  rows: [],
  goneValues: [],
  goneVariants: [],
  next: 1,
})

export const isDirty = (draft: VariantDraft): boolean =>
  draft.rows.length > 0 ||
  draft.goneValues.length > 0 ||
  draft.goneVariants.length > 0 ||
  draft.options.some(
    (option) =>
      option.isNew || option.values.some((value) => value.text !== value.was)
  )

/** The options that make variants: a new one does from its first value on. */
export const liveOptions = (draft: VariantDraft) =>
  draft.options.filter((option) => option.values.length > 0)

/** A saved variant's values as they are now, by option. */
export const valuesOf = (
  draft: VariantDraft,
  variant: FactVariant
): Record<string, string> =>
  Object.fromEntries(
    liveOptions(draft).map((option) => {
      const saved =
        variant.options?.find((o) => o.option_id === option.id)?.value ?? ""
      return [
        option.id,
        option.isNew
          ? option.values[0].text
          : option.values.find((value) => value.was === saved)?.text ?? saved,
      ]
    })
  )

/** The saved variants that stay. */
export const stayingVariants = (
  draft: VariantDraft,
  { variants }: Pick<DraftFacts, "variants">
) =>
  draft.goneVariants.length
    ? variants.filter(({ id }) => !draft.goneVariants.includes(id))
    : variants

const keyOf = (draft: VariantDraft, values: Record<string, string>) =>
  JSON.stringify(liveOptions(draft).map(({ id }) => values[id]))

const combinationCount = (draft: VariantDraft) =>
  liveOptions(draft).reduce((count, option) => count * option.values.length, 1)

/** Every combination of the options' values, in order. */
const combinations = (draft: VariantDraft): Record<string, string>[] =>
  liveOptions(draft).reduce<Record<string, string>[]>(
    (all, option) =>
      all.flatMap((one) =>
        option.values.map(({ text }) => ({ ...one, [option.id]: text }))
      ),
    [{}]
  )

/** Where each combination goes among the rows. */
export const placeOf = (draft: VariantDraft) => {
  const places = liveOptions(draft).map((option) => ({
    id: option.id,
    at: new Map(option.values.map((value, index) => [value.text, index])),
  }))
  return (values: Record<string, string>) =>
    places.reduce(
      (place, { id, at }) =>
        place * (at.size + 1) + (at.get(values[id]) ?? at.size),
      0
    )
}

/** The combinations the product would not have. */
export const missingCombinations = (
  draft: VariantDraft,
  facts: Pick<DraftFacts, "variants">
): Record<string, string>[] => {
  if (!liveOptions(draft).length || combinationCount(draft) > MAX_VARIANTS * 10)
    return []
  const there = new Set([
    ...stayingVariants(draft, facts).map((variant) =>
      keyOf(draft, valuesOf(draft, variant))
    ),
    ...draft.rows.map((row) => keyOf(draft, row.values)),
  ])
  return combinations(draft).filter(
    (values) => !there.has(keyOf(draft, values))
  )
}

type Known = { variant: FactVariant; values: Record<string, string> }

const knownVariants = (
  draft: VariantDraft,
  { variants }: DraftFacts
): Known[] =>
  variants.map((variant) => ({ variant, values: valuesOf(draft, variant) }))

/** The saved variant that shares the most values with a new one, the last of them. */
const closest = (
  known: Known[],
  options: string[],
  values: Record<string, string>,
  from?: string
): FactVariant => {
  const shared = (one: Known) =>
    options.filter((id) => one.values[id] === values[id]).length
  // A variant of the same metal says more of this one than one of its size.
  const isSibling = (one: Known) =>
    options.every((id) => id === from || one.values[id] === values[id])
  return known.reduce((best, one) =>
    shared(one) > shared(best) ||
    (shared(one) === shared(best) && (isSibling(one) || !isSibling(best)))
      ? one
      : best
  ).variant
}

/** The saved variants that differ from a new one in one option alone, and the price they all have. */
const neighbours = (
  known: Known[],
  options: string[],
  values: Record<string, string>,
  from: string,
  currency: string
) => {
  const near = known.filter((one) =>
    options.every((id) => id === from || one.values[id] === values[id])
  )
  const prices = new Set(
    near.map(({ variant }) => variantPrice(variant, currency))
  )
  const [price] = prices
  return {
    from,
    count: near.length,
    price: prices.size === 1 && price != null ? price : null,
  }
}

/**
 * What a new variant takes from the saved ones. It is made like the one that
 * shares the most values with it, the last of them; its price is filled in
 * only when every variant that differs in `from` alone has the same one.
 * With no `from`, the option that says a price for the most variants tells.
 */
const takenFrom = (
  known: Known[],
  options: string[],
  values: Record<string, string>,
  from: string | undefined,
  currency: string
): Pick<DraftRow, "like" | "counted" | "price"> => {
  const told = (from !== undefined ? [from] : options)
    .map((id) => neighbours(known, options, values, id, currency))
    .filter(({ price }) => price !== null)
    .sort((a, b) => b.count - a.count)
  const [best, next] = told
  const isTie = next?.count === best?.count && next?.price !== best?.price
  const price = best && !isTie ? best.price : null
  const like = closest(known, options, values, from ?? best?.from)
  return {
    like: like.id,
    counted: isTracked(like),
    price: price !== null ? String(price) : "",
  }
}

/** The draft over the variants as they are now: a price nobody typed follows its siblings'. */
export const refreshed = (
  draft: VariantDraft,
  facts: DraftFacts
): VariantDraft => {
  if (!draft.rows.length || draft.seen === facts.variants) return draft
  const known = knownVariants(draft, facts)
  if (!known.length) return draft
  const options = liveOptions(draft).map(({ id }) => id)
  return {
    ...draft,
    seen: facts.variants,
    rows: draft.rows.map((row) => {
      const from = options.find((id) => id === row.from)
      const now = takenFrom(known, options, row.values, from, facts.currency)
      return { ...row, ...now, price: row.isPrefilled ? now.price : row.price }
    }),
  }
}

/** The rows for some combinations. */
const addRows = (
  draft: VariantDraft,
  facts: DraftFacts,
  combos: Record<string, string>[],
  from?: string
): VariantDraft => {
  const known = knownVariants(draft, facts)
  if (!combos.length || !known.length) return draft
  const options = liveOptions(draft).map(({ id }) => id)
  const rows = combos.map(
    (values, index): DraftRow => ({
      key: `n${draft.next + index}`,
      values,
      ...takenFrom(known, options, values, from, facts.currency),
      isPrefilled: true,
      from,
      sku: "",
      stock: "",
    })
  )
  return {
    ...draft,
    seen: facts.variants,
    rows: [...draft.rows, ...rows],
    next: draft.next + rows.length,
  }
}

const changeOption = (
  draft: VariantDraft,
  id: string,
  change: (option: DraftOption) => DraftOption
): VariantDraft => ({
  ...draft,
  options: draft.options.map((option) =>
    option.id === id ? change(option) : option
  ),
})

const savedPlace = (saved: { id?: string }[], value: DraftValue) => {
  const place = saved.findIndex(
    (one) => one.id !== undefined && one.id === value.id
  )
  return place < 0 ? saved.length : place
}

/** The values as the save will order them: as they are saved, or by size while new ones join. */
const inPlace = (
  option: DraftOption,
  values: DraftValue[],
  { product }: DraftFacts
) => {
  if (option.isNew) return values
  const saved = (product.options?.find((one) => one.id === option.id)?.values ??
    []) as { id?: string }[]
  // First as saved: "1,5" and "1.5" are one size, and the saved one goes first.
  const placed = [...values].sort(
    (a, b) => savedPlace(saved, a) - savedPlace(saved, b)
  )
  if (
    placed.every((value) => value.id) ||
    !placed.every(({ text }) => NUMBER.test(text))
  ) {
    return placed
  }
  const sizes = sizesOf(placed.map(({ text }) => text))
  return placed.sort((a, b) => sizes.get(a.text)! - sizes.get(b.text)!)
}

/** Whether a saved variant has one of the values that go. */
const goesWith = (
  variant: FactVariant,
  gone: VariantDraft["goneValues"],
  { product }: DraftFacts
) =>
  gone.some(({ option, id }) => {
    const values = (product.options?.find((one) => one.id === option)?.values ??
      []) as {
      id?: string
      value?: string | null
    }[]
    const value = values.find((one) => one.id === id)?.value
    return variant.options?.some(
      (one) => one.option_id === option && one.value === value
    )
  })

/** Adds the values the option doesn't have and makes their variants. Null when the product would have too many. */
export const addValues = (
  draft: VariantDraft,
  facts: DraftFacts,
  id: string,
  typed: string
): VariantDraft | null => {
  const option = draft.options.find((one) => one.id === id)
  if (!option) return draft
  const fresh: string[] = []
  for (const text of splitValues(typed)) {
    if (
      ![...option.values.map((value) => value.text), ...fresh].some((one) =>
        sameName(one, text)
      )
    ) {
      fresh.push(text)
    }
  }
  if (!fresh.length) return draft

  // One of the product's own, taken away and not saved yet, comes back as it was.
  const saved = (facts.product.options?.find((one) => one.id === id)?.values ??
    []) as {
    id?: string
    value?: string | null
  }[]
  const back = draft.goneValues.flatMap((gone) => {
    const value =
      gone.option === id && saved.find((one) => one.id === gone.id)?.value
    return value && fresh.some((text) => sameName(text, value))
      ? [{ id: gone.id, value }]
      : []
  })
  if (back.length) {
    const isBack = (value: string) =>
      back.some((one) => sameName(one.value, value))
    const goneValues = draft.goneValues.filter(
      (gone) => !back.some((one) => one.id === gone.id)
    )
    const returned: VariantDraft = {
      ...changeOption(draft, id, (one) => ({
        ...one,
        values: inPlace(
          one,
          [
            ...one.values,
            ...back.map(
              (value): DraftValue => ({
                id: value.id,
                text: value.value,
                was: value.value,
              })
            ),
          ],
          facts
        ),
      })),
      goneValues,
      goneVariants: draft.goneVariants.filter((gone) => {
        const variant = facts.variants.find((one) => one.id === gone)
        return !variant || goesWith(variant, goneValues, facts)
      }),
    }
    const others = fresh.filter((text) => !isBack(text))
    return others.length
      ? addValues(returned, facts, id, others.join(";"))
      : returned
  }

  const values = inPlace(
    option,
    [...option.values, ...fresh.map((text): DraftValue => ({ text }))],
    facts
  )
  const next = changeOption(draft, id, (one) => ({ ...one, values }))
  // A new option's first value is the saved variants' own.
  const first = option.isNew && !option.values.length ? fresh[0] : null
  const based = first
    ? {
        ...next,
        rows: next.rows.map((row) => ({
          ...row,
          values: { ...row.values, [id]: first },
        })),
      }
    : next
  if (combinationCount(based) > MAX_VARIANTS * 10) return null
  const joining = missingCombinations(based, facts).filter(
    (combo) => combo[id] !== first && fresh.includes(combo[id])
  )
  const total =
    stayingVariants(based, facts).length + based.rows.length + joining.length
  return total > MAX_VARIANTS ? null : addRows(based, facts, joining, id)
}

/** The next two numbers of a series: "18, 20" goes on "22, 24". */
export const nextValues = (option: DraftOption): string[] => {
  const numbers = option.values.map(({ text }) =>
    /^\d+$/.test(text) ? Number(text) : NaN
  )
  if (numbers.length < 2 || numbers.some(Number.isNaN)) return []
  const last = numbers[numbers.length - 1]
  const step = last - numbers[numbers.length - 2]
  return step > 0 ? [last + step, last + step * 2].map(String) : []
}

/** What removing a saved value takes with it. */
export const whatGoes = (
  draft: VariantDraft,
  facts: DraftFacts,
  id: string,
  text: string
): { variants: number; units: number } => {
  const going = stayingVariants(draft, facts).filter(
    (variant) => valuesOf(draft, variant)[id] === text
  )
  return {
    variants: going.length,
    units: going
      .filter(isTracked)
      .reduce(
        (sum, { inventory_quantity }) =>
          sum + Math.max(0, inventory_quantity ?? 0),
        0
      ),
  }
}

/** Takes a value away with its variants: a saved one goes when the draft is saved. */
export const dropValue = (
  draft: VariantDraft,
  facts: DraftFacts,
  id: string,
  text: string
): VariantDraft => {
  const option = draft.options.find((one) => one.id === id)
  const value = option?.values.find((one) => one.text === text)
  if (!option || !value) return draft
  if (option.isNew && option.values.length === 1) {
    // With no value left, the option makes no variants.
    return {
      ...changeOption(draft, id, (one) => ({ ...one, values: [] })),
      rows: withoutOption(draft.rows, id, text),
    }
  }
  const isFirstOfNew = option.isNew && option.values[0].text === text
  const next: VariantDraft = {
    ...changeOption(draft, id, (one) => ({
      ...one,
      values: inPlace(
        one,
        one.values.filter((other) => other !== value),
        facts
      ),
    })),
    rows: draft.rows.filter((row) => row.values[id] !== text),
  }
  if (isFirstOfNew) {
    // The saved variants take the value that is first now, so its rows are theirs.
    const there = new Set(
      stayingVariants(next, facts).map((variant) =>
        keyOf(next, valuesOf(next, variant))
      )
    )
    return {
      ...next,
      rows: next.rows.filter((row) => !there.has(keyOf(next, row.values))),
    }
  }
  if (!value.id) return next
  return {
    ...next,
    goneValues: [...draft.goneValues, { option: id, id: value.id }],
    goneVariants: [
      ...draft.goneVariants,
      ...stayingVariants(draft, facts)
        .filter((variant) => valuesOf(draft, variant)[id] === text)
        .map((variant) => variant.id),
    ],
  }
}

const withoutOption = (
  rows: DraftRow[],
  id: string,
  keep: string | undefined
) =>
  rows
    .filter((row) => keep === undefined || row.values[id] === keep)
    .map((row) => {
      const { [id]: _gone, ...values } = row.values
      return { ...row, values }
    })

/** The same draft when the name is empty, or another value's. */
export const renameValue = (
  draft: VariantDraft,
  id: string,
  from: string,
  typed: string
): VariantDraft => {
  const text = typed.trim()
  const option = draft.options.find((one) => one.id === id)
  if (
    !text ||
    text === from ||
    !option ||
    option.values.some(
      (value) => value.text !== from && sameName(value.text, text)
    )
  ) {
    return draft
  }
  return {
    ...changeOption(draft, id, (one) => ({
      ...one,
      values: one.values.map((value) =>
        value.text === from ? { ...value, text } : value
      ),
    })),
    rows: draft.rows.map((row) =>
      row.values[id] === from
        ? { ...row, values: { ...row.values, [id]: text } }
        : row
    ),
  }
}

export const addOption = (draft: VariantDraft): VariantDraft => ({
  ...draft,
  options: [
    ...draft.options,
    { id: `new_${draft.next}`, title: "", values: [], isNew: true },
  ],
  next: draft.next + 1,
})

export const titleOption = (draft: VariantDraft, id: string, title: string) =>
  changeOption(draft, id, (option) => ({ ...option, title }))

/** Takes back an option that was being added: the rows its other values made go with it. */
export const dropOption = (draft: VariantDraft, id: string): VariantDraft => ({
  ...draft,
  options: draft.options.filter((option) => option.id !== id),
  rows: withoutOption(
    draft.rows,
    id,
    draft.options.find((option) => option.id === id)?.values[0]?.text
  ),
})

export const setCells = (
  draft: VariantDraft,
  keys: string[],
  cells: Partial<Pick<DraftRow, "price" | "sku" | "stock">>
): VariantDraft => ({
  ...draft,
  rows: draft.rows.map((row) =>
    keys.includes(row.key)
      ? {
          ...row,
          ...cells,
          isPrefilled: row.isPrefilled && cells.price === undefined,
        }
      : row
  ),
})

export const skipRow = (draft: VariantDraft, key: string): VariantDraft => ({
  ...draft,
  rows: draft.rows.filter((row) => row.key !== key),
})

export const fillMissing = (
  draft: VariantDraft,
  facts: DraftFacts
): VariantDraft => {
  const missing = missingCombinations(draft, facts)
  const room =
    MAX_VARIANTS - stayingVariants(draft, facts).length - draft.rows.length
  return addRows(draft, facts, missing.slice(0, Math.max(0, room)))
}

/** The new rows, by key, whose price, units or code can't be saved; the options with no name or no values. */
export type DraftProblems = Record<
  "prices" | "stocks" | "skus" | "titles" | "values",
  string[]
>

/** What the draft lacks to be saved; null when nothing. */
export const problemsOf = (
  draft: VariantDraft,
  facts: Pick<DraftFacts, "variants">
): DraftProblems | null => {
  const codes = [...stayingVariants(draft, facts), ...draft.rows].flatMap(
    ({ sku }) => (sku?.trim() ? [sku.trim()] : [])
  )
  const keys = (is: (row: DraftRow) => boolean) =>
    draft.rows.filter(is).map(({ key }) => key)
  const problems: DraftProblems = {
    prices: keys(({ price }) => !price.trim() || isUnread(price)),
    stocks: keys(({ counted, stock }) => counted && isUnread(stock)),
    skus: keys(
      ({ sku }) => codes.filter((code) => code === sku.trim()).length > 1
    ),
    titles: draft.options
      .filter(
        (option) =>
          option.isNew &&
          (!option.title.trim() ||
            draft.options.some(
              (other) => other !== option && sameName(other.title, option.title)
            ))
      )
      .map(({ id }) => id),
    values: draft.options
      .filter((option) => !option.values.length)
      .map(({ id }) => id),
  }
  return Object.values(problems).some((some) => some.length) ? problems : null
}

/** The draft as it is saved. */
export const changeOf = (
  draft: VariantDraft,
  facts: DraftFacts
): VariantChange => {
  const titles = new Map(
    draft.options.map((option) => [option.id, option.title.trim()])
  )
  const options = draft.options
    .filter((option) => !option.isNew)
    .flatMap((option) => {
      const add = option.values
        .filter((value) => !value.id)
        .map((value) => value.text)
      const rename = option.values.flatMap((value) =>
        value.id && value.text !== value.was
          ? [{ id: value.id, value: value.text }]
          : []
      )
      const remove = draft.goneValues
        .filter((gone) => gone.option === option.id)
        .map(({ id }) => id)
      return add.length || rename.length || remove.length
        ? [
            {
              option_id: option.id,
              ...(add.length ? { add } : {}),
              ...(rename.length ? { rename } : {}),
              ...(remove.length ? { remove } : {}),
            },
          ]
        : []
    })
  const newOptions = draft.options
    .filter((option) => option.isNew)
    .map((option) => ({
      title: option.title.trim(),
      values: option.values.map((value) => value.text),
    }))
  const live = liveOptions(draft).map(({ id }) => id)
  const create = draft.rows.map((row) => {
    const like =
      facts.variants.find((variant) => variant.id === row.like) ??
      // Deleted from its own menu meanwhile.
      closest(knownVariants(draft, facts), live, row.values)
    const amount = Number(row.price)
    return {
      options: Object.fromEntries(
        Object.entries(row.values).map(([id, value]) => [
          titles.get(id)!,
          value,
        ])
      ),
      like: like.id,
      // The sibling's own is copied whole: by quantity and by region too.
      ...(variantPrice(like, facts.currency) === amount
        ? {}
        : { price: { currency_code: facts.currency, amount } }),
      ...(row.sku.trim() ? { sku: row.sku.trim() } : {}),
      ...(row.counted ? { stock: Number(row.stock) || 0 } : {}),
    }
  })
  return {
    ...(options.length ? { options } : {}),
    ...(newOptions.length ? { new_options: newOptions } : {}),
    ...(create.length ? { create } : {}),
    ...(draft.goneVariants.length
      ? { remove_variants: draft.goneVariants }
      : {}),
  }
}
