// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render } from "@testing-library/react"
import i18next from "i18next"
import { ReactNode } from "react"
import { I18nextProvider, initReactI18next } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  DEFAULT_OPTION,
  makeFacts,
  makeProduct,
  makeVariant,
} from "../__fixtures__/product"
import { ProductVariantSection } from "../components/product-variant-section"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
})

// A real i18n instance: its useTranslation keeps state, which is what makes a
// changing hook count throw.
const i18n = i18next.createInstance()
void i18n.use(initReactI18next).init({ lng: "es", resources: {} })

vi.mock("../../../../hooks/api/products", () => ({
  useDeleteVariantLazy: () => ({ mutateAsync: vi.fn() }),
}))

afterEach(cleanup)

const wrap = (node: ReactNode) => (
  <I18nextProvider i18n={i18n as never}>
    <MemoryRouter>
      <TooltipProvider>{node}</TooltipProvider>
    </MemoryRouter>
  </I18nextProvider>
)

describe("Variantes y precios across renders", () => {
  it("keeps working when a one-version product's variants change count", () => {
    const product = makeProduct({ options: [DEFAULT_OPTION] })
    const one = makeFacts({ variants: [] })
    const two = makeFacts({
      variants: [makeVariant(null, "M"), makeVariant(null, "XL")],
    })

    const { rerender } = render(
      wrap(<ProductVariantSection product={product} facts={one} />)
    )

    expect(() =>
      rerender(wrap(<ProductVariantSection product={product} facts={two} />))
    ).not.toThrow()
    expect(() =>
      rerender(wrap(<ProductVariantSection product={product} facts={one} />))
    ).not.toThrow()
  })
})
