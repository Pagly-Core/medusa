// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
} from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  // The form's comboboxes watch their own size and place; jsdom has neither.
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  g.ResizeObserver = Observer
  g.IntersectionObserver = Observer
})

/** The server: one product in one version, and how long a read of it takes. */
const server = vi.hoisted(() => ({
  product: {} as Record<string, any>,
  variant: {} as Record<string, any>,
  saved: [] as Record<string, any>[],
  readMs: 0,
}))

vi.mock("../../../../lib/client", () => {
  const read = async <T,>(make: () => T): Promise<T> => {
    const body = make()
    await new Promise((resolve) => setTimeout(resolve, server.readMs))
    return body
  }
  return {
    sdk: {
      admin: {
        product: {
          retrieve: () => read(() => ({ product: { ...server.product } })),
          retrieveVariant: () =>
            read(() => ({ variant: { ...server.variant } })),
          listVariants: () =>
            read(() => ({ variants: [{ ...server.variant }], count: 1 })),
          updateVariant: async (
            _product: string,
            _variant: string,
            { options: _options, ...payload }: Record<string, any>
          ) => {
            server.saved.push({ options: _options, ...payload })
            server.variant = { ...server.variant, ...payload }
            return { product: { id: "prod_taza" } }
          },
        },
        store: {
          list: async () => ({
            stores: [
              {
                supported_currencies: [
                  { currency_code: "uyu", is_default: true },
                ],
              },
            ],
          }),
        },
        priceList: { list: async () => ({ price_lists: [] }) },
      },
    },
  }
})

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "es" },
  }),
}))

import { queryClient } from "../../../../lib/query-client"
import * as editVariant from "../../../product-variants/product-variant-edit"
import { DEFAULT_OPTION, makeProduct, makeVariant } from "../__fixtures__/product"
import { ProductVariantSection } from "../components/product-variant-section"
import { useProductPageFacts } from "../use-product-page-facts"

const Page = () => {
  const facts = useProductPageFacts(server.product as any, null)
  return (
    <>
      <ProductVariantSection product={server.product as any} facts={facts} />
      <Outlet />
    </>
  )
}

const openPage = () => {
  const router = createMemoryRouter(
    [
      {
        path: "/products/:id",
        element: <Page />,
        children: [
          {
            path: "edit-variant",
            loader: editVariant.loader,
            Component: editVariant.Component,
          },
        ],
      },
    ],
    { initialEntries: ["/products/prod_taza"] }
  )
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  )
  return router
}

const pencil = (name: string) =>
  // The open drawer hides the page behind it from screen readers.
  document.querySelector<HTMLElement>(
    `a[aria-label="products.page.variants.${name}"]`
  )!

const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`form input[name="${name}"]`)!

const openForm = async (name: string) => {
  await waitFor(() => expect(pencil(name)).toBeTruthy())
  fireEvent.click(pencil(name))
  await waitFor(() => expect(field("sku")).toBeTruthy())
}

const save = async () => {
  const before = server.saved.length
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))
  await waitFor(() => expect(server.saved.length).toBe(before + 1))
  await waitFor(() => expect(field("sku")).toBeNull())
}

const codeRow = () =>
  screen.getByText("fields.barcode", { ignore: "label" }).nextElementSibling!
    .textContent

beforeEach(() => {
  queryClient.clear()
  server.saved = []
  server.readMs = 0
  server.product = makeProduct({
    id: "prod_taza",
    title: "Taza",
    options: [DEFAULT_OPTION],
  })
  server.variant = makeVariant(null, null, {
    id: "variant_taza",
    product_id: "prod_taza",
    title: "Default variant",
    sku: "TAZA-01",
    barcode: null,
    ean: null,
    upc: null,
    options: [
      {
        id: "optval_default",
        option_id: "opt_default",
        value: "Default option value",
      },
    ],
  })
})

afterEach(() => {
  cleanup()
})

describe("the codes of a product in one version, from its page", () => {
  it("saves the barcode with the title and options as they were, and shows it", async () => {
    const router = openPage()
    await openForm("editBarcode")
    fireEvent.change(field("barcode"), { target: { value: "7730001000031" } })
    await save()

    expect(server.saved[0]).toMatchObject({
      title: "Default variant",
      options: { "Default option": "Default option value" },
      sku: "TAZA-01",
      barcode: "7730001000031",
      ean: null,
      upc: null,
      manage_inventory: true,
      allow_backorder: false,
    })
    expect(router.state.location.pathname).toMatch(/^\/products\/prod_taza\/?$/)
    await waitFor(() => expect(codeRow()).toBe("7730001000031"))
  })

  it("saves a product that has no options at all", async () => {
    server.product = { ...server.product, options: [] }
    server.variant = { ...server.variant, options: [] }
    openPage()
    await openForm("editBarcode")
    fireEvent.change(field("barcode"), { target: { value: "7730001000031" } })
    await save()

    expect(server.saved[0]).toMatchObject({
      title: "Default variant",
      options: {},
      barcode: "7730001000031",
    })
  })

  // The form fills in once, so an old copy would put the old SKU back.
  it("opens on what was just saved, even while the page still reads it", async () => {
    openPage()
    await openForm("editSku")
    fireEvent.change(field("sku"), { target: { value: "TAZA-02" } })
    server.readMs = 60
    await save()
    await openForm("editBarcode")
    expect(field("sku").value).toBe("TAZA-02")

    fireEvent.change(field("barcode"), { target: { value: "7730001000031" } })
    await save()
    expect(server.saved[1]).toMatchObject({
      sku: "TAZA-02",
      barcode: "7730001000031",
    })
  })
})
