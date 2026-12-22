// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { boxesAround } from "../__fixtures__/boxes"
import { makeProduct } from "../__fixtures__/product"
import { ProductSearchPreview } from "../components/product-search-preview"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  g.__STOREFRONT_URL__ = ""
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "es" },
  }),
}))

vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({ store: { name: "Salvajes" } }),
}))

vi.mock("../../../../lib/storefront", () => ({
  useStorefrontHref: () => (path: string) => `https://www.salvajes.com${path}`,
}))

afterEach(cleanup)

const renderCard = (over: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter initialEntries={["/products/prod_1"]}>
      <TooltipProvider>
        <Routes>
          <Route
            path="/products/:id"
            element={<ProductSearchPreview product={makeProduct(over)} />}
          />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>
  )

const resultTitle = (product: string) =>
  `products.page.search.titleWithStore ${JSON.stringify({
    product,
    store: "Salvajes",
  })}`

/**
 * Pagly: "Cómo se ve en Google" shows what a search engine is given for the
 * product, by the same rule the storefront's meta tags use: its SEO title,
 * else its name; its SEO description, else its subtitle, else its
 * description.
 */
describe("the product's search preview", () => {
  it("shows the store's address and the product's path", () => {
    renderCard()

    expect(
      screen.getByText("salvajes.com > products.domain > remera-lino")
    ).toBeTruthy()
  })

  // Pagly: no box inside the card.
  it("shows the result straight in the card", () => {
    renderCard()

    expect(boxesAround(screen.getByText(resultTitle("Remera lino")))).toEqual(
      []
    )
  })

  it("shows the name and the subtitle while the product has no SEO texts", () => {
    renderCard()

    expect(screen.getByText(resultTitle("Remera lino"))).toBeTruthy()
    expect(screen.getByText("Lino 100 %, corte recto")).toBeTruthy()
    expect(screen.queryByText(/Remera de lino con cuello redondo/)).toBeNull()
  })

  it("shows the description as plain text when there's no subtitle", () => {
    renderCard({ subtitle: null })

    expect(screen.getByText("Remera de lino con cuello redondo.")).toBeTruthy()
  })

  it("shows the product's SEO texts when it has them", () => {
    renderCard({
      metadata: {
        seo: {
          title: "Remera de lino hecha en Uruguay",
          description: "Fresca, de corte recto, para todo el verano.",
        },
      },
    })

    expect(
      screen.getByText(resultTitle("Remera de lino hecha en Uruguay"))
    ).toBeTruthy()
    expect(
      screen.getByText("Fresca, de corte recto, para todo el verano.")
    ).toBeTruthy()
    expect(screen.queryByText("Lino 100 %, corte recto")).toBeNull()
  })

  it("cuts a long description where a result does, at a word", () => {
    const words = Array.from({ length: 40 }, (_, i) => `palabra${i}`)
    renderCard({ metadata: { seo: { description: words.join(" ") } } })

    const snippet = screen.getByText(/^palabra0 /).textContent ?? ""
    expect(snippet.endsWith("...")).toBe(true)
    expect(snippet.length).toBeLessThanOrEqual(158)
    expect(words).toContain(snippet.slice(0, -3).split(" ").pop())
  })

  it("has no description line when the product says nothing", () => {
    const { container } = renderCard({ subtitle: null, description: null })

    expect(
      container.querySelectorAll("[data-part=search-result] > *")
    ).toHaveLength(2)
  })

  it("opens the SEO drawer from its pencil", () => {
    renderCard()

    expect(
      screen
        .getByRole("link", { name: "products.page.search.edit" })
        .getAttribute("href")
    ).toBe("/products/prod_1/seo")
  })
})
