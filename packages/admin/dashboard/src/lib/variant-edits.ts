import type { ReactNode } from "react"

/**
 * Pagly: where @pagly/storefront registers how the product page saves the
 * changes made on its variants card, on globalThis, as it registers its bulk
 * changes. Core draws the card and keeps what is being typed; the plugin
 * brings the admin's one save bar and the route that saves it all at once.
 */
export const VARIANT_EDITS_KEY = "__paglyVariantEdits"

export type VariantChange = {
  options?: {
    option_id: string
    add?: string[]
    rename?: { id: string; value: string }[]
    remove?: string[]
  }[]
  new_options?: { title: string; values: string[] }[]
  create?: {
    options: Record<string, string>
    /** The variant it is made like. */
    like: string
    /** Only when it is not that variant's. */
    price?: { currency_code: string; amount: number }
    sku?: string
    stock?: number
  }[]
  /** Where the new variants' units go, in a store that sells from several places. */
  location_id?: string
  remove_variants?: string[]
}

/** Saves all of it or nothing. A code another product has comes back to be marked. */
export type SendVariantChange = (
  productId: string,
  change: VariantChange
) => Promise<{ takenSku?: string } | void>

export type VariantSaveSection = {
  dirty: boolean
  /**
   * Called by the save bar with what sends the change; `false` when something
   * on the card is missing, and the bar takes the merchant to it.
   */
  onSave: (send: SendVariantChange) => Promise<void | false>
  onDiscard: () => void
}

export type VariantEdits = {
  /** Draws nothing: puts the card's changes on the admin's save bar. */
  SaveSection: (section: VariantSaveSection) => ReactNode
}

/** What saves the card's changes, or undefined while nothing does. */
export const registeredVariantEdits = (): VariantEdits | undefined => {
  const registered = (globalThis as Record<string, unknown>)[
    VARIANT_EDITS_KEY
  ] as Partial<VariantEdits> | undefined

  return typeof registered?.SaveSection === "function"
    ? (registered as VariantEdits)
    : undefined
}
