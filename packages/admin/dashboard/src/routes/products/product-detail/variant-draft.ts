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
export type DraftOption = { id: string; title: string; values: DraftValue[]; isNew?: true }

/** A variant to be made. */
export type DraftRow = {
  key: string
  /** Its value of each option, by the option's id. */
  values: Record<string, string>
  /** The variant it is made like, and whether that one counts its units. */
  like: string
  counted: boolean
  price: string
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

const NUMBER = /^\d+([.,]\d+)?$/
const numberOf = (text: string) => Number(text.replace(",", "."))

export const startDraft = ({ product }: Pick<DraftFacts, "product">): VariantDraft => ({
  options: realOptions(product).map((option) => ({
    id: option.id,
    title: option.title,
    values: ((option.values ?? []) as { id?: string; value?: string | null }[]).flatMap(
      ({ id, value }) => (value ? [{ id, text: value, was: value }] : [])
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
    (option) => option.isNew || option.values.some((value) => value.text !== value.was)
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
      const saved = variant.options?.find((o) => o.option_id === option.id)?.value ?? ""
      return [
        option.id,
        option.isNew
          ? option.values[0].text
          : option.values.find((value) => value.was === saved)?.text ?? saved,
      ]
    })
  )

/** The saved variants that stay. */
export const stayingVariants = (draft: VariantDraft, { variants }: Pick<DraftFacts, "variants">) =>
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
      (place, { id, at }) => place * (at.size + 1) + (at.get(values[id]) ?? at.size),
      0
    )
}

/** The combinations the product would not have. */
export const missingCombinations = (
  draft: VariantDraft,
  facts: Pick<DraftFacts, "variants">
): Record<string, string>[] => {
  if (!liveOptions(draft).length || combinationCount(draft) > MAX_VARIANTS * 10) return []
  const there = new Set([
    ...stayingVariants(draft, facts).map((variant) => keyOf(draft, valuesOf(draft, variant))),
    ...draft.rows.map((row) => keyOf(draft, row.values)),
  ])
  return combinations(draft).filter((values) => !there.has(keyOf(draft, values)))
}

/**
 * The rows for some combinations. Each is made like the saved variant that
 * shares the most values with it, the last of them; its price is filled in
 * only when every variant that differs in `from` alone has the same one.
 */
const addRows = (
  draft: VariantDraft,
  facts: DraftFacts,
  combos: Record<string, string>[],
  from: string
): VariantDraft => {
  const known = facts.variants.map((variant) => ({ variant, values: valuesOf(draft, variant) }))
  if (!combos.length || !known.length) return draft
  const options = liveOptions(draft).map(({ id }) => id)
  const rows = combos.map((values, index): DraftRow => {
    const shared = (one: Record<string, string>) =>
      options.filter((id) => one[id] === values[id]).length
    const like = known.reduce((best, one) =>
      shared(one.values) >= shared(best.values) &&
      // A variant of the same metal says more of this one than one of its size.
      (shared(one.values) > shared(best.values) ||
        options.every((id) => id === from || one.values[id] === values[id]) ||
        !options.every((id) => id === from || best.values[id] === values[id]))
        ? one
        : best
    ).variant
    const near = known.filter((one) =>
      options.every((id) => id === from || one.values[id] === values[id])
    )
    const prices = new Set(near.map(({ variant }) => variantPrice(variant, facts.currency)))
    const [price] = prices
    return {
      key: `n${draft.next + index}`,
      values,
      like: like.id,
      counted: isTracked(like),
      price: prices.size === 1 && price != null ? String(price) : "",
      sku: "",
      stock: "",
    }
  })
  return { ...draft, rows: [...draft.rows, ...rows], next: draft.next + rows.length }
}

const changeOption = (
  draft: VariantDraft,
  id: string,
  change: (option: DraftOption) => DraftOption
): VariantDraft => ({
  ...draft,
  options: draft.options.map((option) => (option.id === id ? change(option) : option)),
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
    if (![...option.values.map((value) => value.text), ...fresh].some((one) => sameName(one, text))) {
      fresh.push(text)
    }
  }
  if (!fresh.length) return draft

  const values = [
    ...option.values,
    // One taken away before it was saved comes back as it was.
    ...fresh.map((text): DraftValue => ({ text })),
  ]
  if (values.every(({ text }) => NUMBER.test(text)) && !option.isNew) {
    values.sort((a, b) => numberOf(a.text) - numberOf(b.text))
  }
  const next = changeOption(draft, id, (one) => ({ ...one, values }))
  // A new option's first value is the saved variants' own.
  const first = option.isNew && !option.values.length ? fresh[0] : null
  const based = first
    ? { ...next, rows: next.rows.map((row) => ({ ...row, values: { ...row.values, [id]: first } })) }
    : next
  if (combinationCount(based) > MAX_VARIANTS * 10) return null
  const joining = missingCombinations(based, facts).filter(
    (combo) => combo[id] !== first && fresh.includes(combo[id])
  )
  const total = stayingVariants(based, facts).length + based.rows.length + joining.length
  return total > MAX_VARIANTS ? null : addRows(based, facts, joining, id)
}

/** The next two numbers of a series: "18, 20" goes on "22, 24". */
export const nextValues = (option: DraftOption): string[] => {
  const numbers = option.values.map(({ text }) => (/^\d+$/.test(text) ? Number(text) : NaN))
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
      .reduce((sum, { inventory_quantity }) => sum + Math.max(0, inventory_quantity ?? 0), 0),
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
      values: one.values.filter((other) => other !== value),
    })),
    rows: draft.rows.filter((row) => row.values[id] !== text),
  }
  if (isFirstOfNew) {
    // The saved variants take the value that is first now, so its rows are theirs.
    const there = new Set(
      stayingVariants(next, facts).map((variant) => keyOf(next, valuesOf(next, variant)))
    )
    return { ...next, rows: next.rows.filter((row) => !there.has(keyOf(next, row.values))) }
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

const withoutOption = (rows: DraftRow[], id: string, keep: string | undefined) =>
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
    option.values.some((value) => value.text !== from && sameName(value.text, text))
  ) {
    return draft
  }
  return {
    ...changeOption(draft, id, (one) => ({
      ...one,
      values: one.values.map((value) => (value.text === from ? { ...value, text } : value)),
    })),
    rows: draft.rows.map((row) =>
      row.values[id] === from ? { ...row, values: { ...row.values, [id]: text } } : row
    ),
  }
}

export const addOption = (draft: VariantDraft): VariantDraft => ({
  ...draft,
  options: [...draft.options, { id: `new_${draft.next}`, title: "", values: [], isNew: true }],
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
  rows: draft.rows.map((row) => (keys.includes(row.key) ? { ...row, ...cells } : row)),
})

export const skipRow = (draft: VariantDraft, key: string): VariantDraft => ({
  ...draft,
  rows: draft.rows.filter((row) => row.key !== key),
})

export const fillMissing = (draft: VariantDraft, facts: DraftFacts): VariantDraft => {
  const missing = missingCombinations(draft, facts)
  const room = MAX_VARIANTS - stayingVariants(draft, facts).length - draft.rows.length
  return addRows(draft, facts, missing.slice(0, Math.max(0, room)), liveOptions(draft)[0]?.id ?? "")
}

export type DraftProblems = { prices: string[]; titles: string[]; values: string[] }

/** What the draft lacks to be saved; null when nothing. */
export const problemsOf = (draft: VariantDraft): DraftProblems | null => {
  const problems: DraftProblems = {
    prices: draft.rows.filter((row) => !(Number(row.price) > 0)).map((row) => row.key),
    titles: draft.options
      .filter(
        (option) =>
          option.isNew &&
          (!option.title.trim() ||
            draft.options.some((other) => other !== option && sameName(other.title, option.title)))
      )
      .map(({ id }) => id),
    values: draft.options.filter((option) => !option.values.length).map(({ id }) => id),
  }
  return problems.prices.length || problems.titles.length || problems.values.length
    ? problems
    : null
}

/** The draft as it is saved. */
export const changeOf = (draft: VariantDraft, facts: DraftFacts): VariantChange => {
  const titles = new Map(draft.options.map((option) => [option.id, option.title.trim()]))
  const options = draft.options
    .filter((option) => !option.isNew)
    .flatMap((option) => {
      const add = option.values.filter((value) => !value.id).map((value) => value.text)
      const rename = option.values.flatMap((value) =>
        value.id && value.text !== value.was ? [{ id: value.id, value: value.text }] : []
      )
      const remove = draft.goneValues.filter((gone) => gone.option === option.id).map(({ id }) => id)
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
  const create = draft.rows.map((row) => {
    const like = facts.variants.find((variant) => variant.id === row.like)
    const amount = Number(row.price)
    return {
      options: Object.fromEntries(
        Object.entries(row.values).map(([id, value]) => [titles.get(id)!, value])
      ),
      like: row.like,
      // The sibling's own is copied whole: by quantity and by region too.
      ...(like && variantPrice(like, facts.currency) === amount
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
    ...(draft.goneVariants.length ? { remove_variants: draft.goneVariants } : {}),
  }
}
