import { describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

import { hasNoProduct } from "../use-inventory-table-columns"

/** Pagly: stock with no variant is listed, and says it has no product. */
describe("stock without a product", () => {
  it("is what no variant takes its stock from", () => {
    expect(hasNoProduct({ id: "iitem_1" } as never)).toBe(true)
    expect(hasNoProduct({ id: "iitem_1", variants: [] } as never)).toBe(true)
  })

  it("is not what one or several variants share", () => {
    expect(hasNoProduct({ id: "iitem_1", variants: [{ title: "S" }] } as never)).toBe(false)
    expect(hasNoProduct({ id: "iitem_1", variants: [{}, {}] } as never)).toBe(false)
  })
})
