import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * Pagly: every admin spot that shows a product's photo shows it whole. Tall
 * cans (148×370, the "monster" store on staging, 2026-12-05) filled their
 * square tiles with object-cover, so only a strip of the middle showed.
 */
const SHOWS_PRODUCT_PHOTOS = [
  "components/common/thumbnail/thumbnail.tsx",
  "lib/table/cell-renderers.tsx",
  "routes/products/product-detail/components/product-header/product-header.tsx",
  "routes/products/product-detail/components/product-media-section/product-media-section.tsx",
  "routes/products/product-media/components/edit-product-media-form/edit-product-media-form.tsx",
  "routes/products/product-media/components/product-media-gallery/product-media-gallery.tsx",
  "routes/products/product-create/components/product-create-details-form/components/product-create-details-media-section/product-create-details-media-section.tsx",
  "routes/product-variants/product-variant-detail/components/variant-media-section/variant-media-section.tsx",
  "routes/product-variants/product-variant-media/components/edit-product-variant-media-form/edit-product-variant-media-form.tsx",
  "routes/inventory/inventory-detail/components/inventory-item-header.tsx",
]

const source = (path: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../../${path}`, import.meta.url)),
    "utf8"
  )

describe("product photos in the admin", () => {
  it.each(SHOWS_PRODUCT_PHOTOS)("are never cropped in %s", (path) => {
    expect(source(path)).not.toMatch(/\bobject-cover\b/)
    expect(source(path)).toMatch(/\bobject-contain\b/)
  })
})
