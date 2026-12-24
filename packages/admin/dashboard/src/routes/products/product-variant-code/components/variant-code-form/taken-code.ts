export type CodeField = "sku" | "barcode" | "ean" | "upc"

/**
 * Which code a refused save says another product already has. The server only
 * says it in words: "Product variant with sku: A-1, already exists."; with many
 * stores, the store's id comes before the code. Those words are the error's
 * `original_message` when its message was put in the admin's language.
 */
export const takenCode = (error: {
  message: string
  original_message?: string
}): CodeField | null =>
  ((error.original_message ?? error.message).match(
    / with (?:tenant_id: [^,]*, )?(sku|barcode|ean|upc): .*already exists/s
  )?.[1] as CodeField | undefined) ?? null
