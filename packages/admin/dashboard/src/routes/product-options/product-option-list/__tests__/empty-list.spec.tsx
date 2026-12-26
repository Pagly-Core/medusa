// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
})

const store = vi.hoisted(() => ({ exclusive: 0 as number | undefined }))

vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))
vi.mock("../../../../hooks/api/product-options", async (original) => ({
  ...(await original<object>()),
  // The store has no shared options; `exclusive` belong to one product each.
  useProductOptions: (query: { is_exclusive?: boolean }, options?: { enabled?: boolean }) =>
    options?.enabled === false
      ? { isLoading: false, isError: false }
      : {
          product_options: [],
          count: query.is_exclusive === false ? 0 : store.exclusive,
          isLoading: query.is_exclusive !== false && store.exclusive === undefined,
          isError: false,
        },
}))

import es from "../../../../i18n/translations/es.json"
import { ProductOptionListTable } from "../components/product-option-list-table/product-option-list-table"

beforeAll(() => {
  Element.prototype.scroll = () => {}
})
afterEach(cleanup)

const renderList = async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "es", resources: { es: { translation: es } } })
  render(
    <I18nextProvider i18n={i18n as never}>
      <MemoryRouter>
        <TooltipProvider>
          <ProductOptionListTable />
        </TooltipProvider>
      </MemoryRouter>
    </I18nextProvider>
  )
  await waitFor(() =>
    expect(screen.getByText(es.emptyStates.productOptions.action)).toBeTruthy()
  )
}

/** Pagly: this page sets `is_exclusive` by itself, which is nobody's search. */
describe("an empty Opciones", () => {
  it("shows only its picture in a store with no options, as every other list", async () => {
    store.exclusive = 0
    await renderList()
    await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull())
  })

  it("shows no search that then goes away while it finds out", async () => {
    store.exclusive = undefined
    const i18n = createInstance()
    await i18n.init({ lng: "es", resources: { es: { translation: es } } })
    render(
      <I18nextProvider i18n={i18n as never}>
        <MemoryRouter>
          <TooltipProvider>
            <ProductOptionListTable />
          </TooltipProvider>
        </MemoryRouter>
      </I18nextProvider>
    )
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.queryByText(es.emptyStates.productOptions.action)).toBeNull()
  })

  it("keeps the filter when there are options of one product to find with it", async () => {
    store.exclusive = 3
    await renderList()
    expect(screen.getByRole("searchbox")).toBeTruthy()
  })
})
