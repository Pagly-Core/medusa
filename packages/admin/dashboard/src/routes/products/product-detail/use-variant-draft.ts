import { HttpTypes } from "@medusajs/types"
import { usePrompt } from "@medusajs/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  registeredVariantEdits,
  SendVariantChange,
} from "../../../lib/variant-edits"
import { FactProduct, FactVariant } from "./product-facts"
import { ProductPageFacts } from "./use-product-page-facts"
import { useStockPlace } from "./use-stock-place"
import {
  addValues,
  changeOf,
  dropValue,
  isDirty,
  liveOptions,
  placeOf,
  problemsOf,
  refreshed,
  startDraft,
  stayingVariants,
  valuesOf,
  whatGoes,
  type DraftFacts,
  type DraftRow,
  type VariantDraft,
} from "./variant-draft"

/** A field with text the draft doesn't have yet: null when it can't be taken. */
type Typing = {
  take: (draft: VariantDraft, facts: DraftFacts) => VariantDraft | null
  /** Called once it is in the draft. */
  taken: () => void
}

type Shown = { product: HttpTypes.AdminProduct; facts: ProductPageFacts }

/**
 * Pagly: the variants card while it is being changed. The card draws
 * `product` and `variants`, which are the saved ones with the changes on
 * them, and nothing is written until the admin's save bar saves it all.
 */
export const useVariantDraft = (live: Shown) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const [stored, setKept] = useState<VariantDraft | null>(null)
  // What was there when the save began: it stays on the card until the new
  // ones are read, or they would show twice.
  const [held, setHeld] = useState<Shown | null>(null)
  const [isTried, setIsTried] = useState(false)
  const [takenSku, setTakenSku] = useState<string>()
  /** The option a value is being typed for, and the one that can't take more. */
  const [adding, setAdding] = useState<string | null>(null)
  const [full, setFull] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const typing = useRef<Typing | null>(null)
  const isSaving = useRef(false)

  const { product, facts: page } = held ?? live
  const edits =
    page.isPending || !page.currency || !page.variants.length
      ? undefined
      : registeredVariantEdits()
  const facts = useMemo(
    (): DraftFacts => ({
      product: product as FactProduct,
      variants: page.variants,
      currency: page.currency,
    }),
    [product, page.variants, page.currency]
  )
  const kept = useMemo(
    () => stored && refreshed(stored, facts),
    [stored, facts]
  )
  const fresh = useMemo(
    () => startDraft({ product: product as FactProduct }),
    [product]
  )
  const draft = kept ?? fresh
  const problems = isTried ? problemsOf(draft, facts) : null
  const stock = useStockPlace(
    page,
    draft.rows.some(({ counted }) => counted)
  )

  const change = (next: VariantDraft) => {
    // What is saved is what was there when the save began.
    if (isSaving.current) return
    setKept(isDirty(next) ? next : null)
    setFull(null)
  }
  const reset = () => {
    setKept(null)
    setIsTried(false)
    setTakenSku(undefined)
    setAdding(null)
    setFull(null)
    setIsEditing(false)
    stock.pick(null)
  }

  const add = (option: string, typed: string) => {
    const next = addValues(draft, facts, option, typed)
    if (!next) {
      setFull(option)
      return
    }
    if (next !== draft) {
      change(next)
      setIsTried(false)
    }
  }

  /** A value saved with its variants asks first: they go when the card is saved. */
  const drop = async (option: string, text: string) => {
    const going = whatGoes(draft, facts, option, text)
    const { title, values, isNew } = draft.options.find(
      (one) => one.id === option
    )!
    const isSaved = !isNew && !!values.find((value) => value.text === text)?.id
    if (isSaved && going.variants) {
      const words = {
        count: going.variants,
        units: t("products.page.variants.units", { count: going.units }),
      }
      const isSure = await prompt({
        title: t("products.page.variants.deleteValueTitle", {
          option: title.toLowerCase(),
          value: text,
        }),
        description: going.units
          ? t("products.page.variants.deleteValueUnits", words)
          : t("products.page.variants.deleteValue", words),
        confirmText: t("actions.delete"),
        cancelText: t("actions.cancel"),
      })
      if (!isSure) return
    }
    change(dropValue(draft, facts, option, text))
  }

  const save = async (send: SendVariantChange): Promise<void | false> => {
    if (isSaving.current) return false
    setIsTried(true)
    setTakenSku(undefined)
    // Saved from the keyboard, with the cursor still in a field.
    const field = typing.current
    const whole = field ? field.take(draft, facts) : draft
    if (!whole) return false
    if (field) {
      change(whole)
      field.taken()
    }
    if (problemsOf(whole, facts)) return false
    isSaving.current = true
    setHeld({ product, facts: page })
    try {
      const saved = await send(product.id, {
        ...changeOf(whole, facts),
        ...(stock.places.length ? { location_id: stock.place } : {}),
      })
      if (saved?.takenSku) {
        setTakenSku(saved.takenSku)
        return false
      }
      reset()
    } finally {
      isSaving.current = false
      setHeld(null)
    }
  }

  const shown = useMemo(
    () => (kept ? drawn(kept, product, page) : null),
    [kept, product, page]
  )

  return {
    edits,
    draft,
    facts,
    page,
    isDirty: !!kept,
    isSaving: !!held,
    typing,
    product: shown?.product ?? product,
    /** The saved variants that stay, with the values they have now. */
    variants: shown?.variants ?? page.variants,
    /** The new ones, drawn as variants, and what is typed in each. */
    joining: shown?.joining ?? NONE,
    rows: shown?.rows ?? NO_ROWS,
    problems,
    takenSku,
    stock,
    adding,
    setAdding,
    full,
    setFull,
    isEditing,
    setIsEditing,
    change,
    add,
    drop,
    save,
    reset,
  }
}

export type VariantCard = ReturnType<typeof useVariantDraft>

/** Has the save take what is still in a field, while there is something in it. */
export const useTyping = ({ typing }: VariantCard, field: Typing | null) =>
  useEffect(() => {
    typing.current = field
    return () => {
      if (typing.current === field) typing.current = null
    }
  }, [typing, field])

const NONE: FactVariant[] = []
const NO_ROWS: ReadonlyMap<string, DraftRow> = new Map()

/** The product and its variants as the draft has them. */
const drawn = (
  draft: VariantDraft,
  product: HttpTypes.AdminProduct,
  { variants, currency }: ProductPageFacts
) => {
  const options = liveOptions(draft)
  const withValues = (values: Record<string, string>) =>
    options.map(({ id }) => ({ option_id: id, value: values[id] }))
  return {
    product: {
      ...product,
      options: options.map((option) => ({
        id: option.id,
        title: option.title,
        values: option.values.map(({ id, text }) => ({ id, value: text })),
      })),
    } as unknown as HttpTypes.AdminProduct,
    variants: stayingVariants(draft, { variants }).map((variant) =>
      options.length
        ? { ...variant, options: withValues(valuesOf(draft, variant)) }
        : variant
    ),
    joining: draft.rows.map(
      (row): FactVariant => ({
        id: row.key,
        title: "",
        sku: row.sku,
        manage_inventory: row.counted,
        allow_backorder: false,
        inventory_quantity: Number(row.stock) || 0,
        prices:
          row.price && Number.isFinite(Number(row.price))
            ? [
                {
                  amount: Number(row.price),
                  currency_code: currency,
                  rules: {},
                },
              ]
            : [],
        options: withValues(row.values),
      })
    ),
    rows: new Map(draft.rows.map((row) => [row.key, row])),
  }
}

/** The rows in the order of the options' values. */
export const inOrder = (
  draft: VariantDraft,
  variants: FactVariant[]
): FactVariant[] => {
  const place = placeOf(draft)
  const at = new Map(
    variants.map((variant) => [
      variant.id,
      place(
        Object.fromEntries(
          (variant.options ?? []).map(({ option_id, value }) => [
            option_id ?? "",
            value ?? "",
          ])
        )
      ),
    ])
  )
  return [...variants].sort((a, b) => at.get(a.id)! - at.get(b.id)!)
}
