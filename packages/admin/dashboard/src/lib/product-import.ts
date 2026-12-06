import type { ComponentType } from "react"

/**
 * Pagly: where @pagly/storefront registers its product import on globalThis,
 * as it registers the media picker. With one registered, Productos › Importar
 * renders it in the drawer in place of Medusa's CSV import.
 */
export const PRODUCT_IMPORT_KEY = "__paglyProductImport"

export type ProductImportProps = {
  /** Closes the drawer. */
  onClose: () => void
  /** Products were made or published: the product list reads them again. */
  onProductsChanged: () => void
}

/** The registered import, or undefined while none is. */
export const registeredProductImport = ():
  | ComponentType<ProductImportProps>
  | undefined => {
  const registered = (globalThis as Record<string, unknown>)[PRODUCT_IMPORT_KEY]

  return typeof registered === "function"
    ? (registered as ComponentType<ProductImportProps>)
    : undefined
}
