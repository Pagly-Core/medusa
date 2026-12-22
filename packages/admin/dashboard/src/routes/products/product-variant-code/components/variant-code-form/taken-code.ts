export type CodeField = "sku" | "barcode" | "ean" | "upc"

/**
 * Which code a refused save says another product already has. The server only
 * says it in words: "Product variant with sku: A-1, already exists."; with many
 * stores, the store's id comes before the code.
 */
export const takenCode = (message: string): CodeField | null =>
  (message.match(
    / with (?:tenant_id: [^,]*, )?(sku|barcode|ean|upc): .*already exists/s
  )?.[1] as CodeField | undefined) ?? null
