// @vitest-environment jsdom
import { TooltipProvider, toast } from "@medusajs/ui"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { Outlet, RouterProvider, createMemoryRouter } from "react-router-dom"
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
  /** What the next save is refused with. */
  refusal: null as string | null,
  readMs: 0,
  /** Holds the answer to the next save until it resolves. */
  gate: null as Promise<void> | null,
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
            const { gate, refusal } = server
            server.gate = null
            server.refusal = null
            await new Promise((resolve) => setTimeout(resolve, server.readMs))
            await gate
            if (refusal) {
              throw new Error(refusal)
            }
            server.saved.push(
              _options ? { options: _options, ...payload } : payload
            )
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
import * as variantCode from "../../product-variant-code"
import {
  DEFAULT_OPTION,
  SIZE,
  makeProduct,
  makeVariant,
} from "../__fixtures__/product"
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
          {
            path: "variant-code",
            loader: variantCode.loader,
            Component: variantCode.Component,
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

const fields = () =>
  [...document.querySelectorAll<HTMLInputElement>("form input")].map(
    (input) => input.name
  )

const wait = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

/** Clicks a pencil, and returns as soon as its drawer has the field. */
const clickPencil = async (name: string, first: string) => {
  await waitFor(() => expect(pencil(name)).toBeTruthy())
  fireEvent.click(pencil(name))
  await waitFor(() => expect(field(first)).toBeTruthy())
}

/** Opens the drawer behind a pencil, and scans nothing for a moment. */
const openCode = async (name: string, first: string) => {
  await clickPencil(name, first)
  await wait(150)
}

/** Keys as a scanner sends them: to whatever has the focus, over what is selected. */
const press = (keys: string) => {
  for (const key of keys) {
    const input = document.activeElement as HTMLInputElement
    const isTyped = fireEvent.keyDown(input, {
      key: key === "\n" ? "Enter" : key,
    })
    if (isTyped && key !== "\n" && input instanceof HTMLInputElement) {
      const [start, end] = [input.selectionStart!, input.selectionEnd!]
      const value = input.value.slice(0, start) + key + input.value.slice(end)
      fireEvent.change(input, { target: { value } })
      input.setSelectionRange(start + 1, start + 1)
    }
  }
}

/** Holds the next save's answer; the function it returns lets it through. */
const holdAnswer = (refusal: string | null = null) => {
  let release = () => {}
  server.gate = new Promise((resolve) => (release = resolve))
  server.refusal = refusal
  return async () => {
    release()
    await wait(30)
  }
}

const TAKEN = "77300010001"
const FREE = "77300010400330"
const TAKEN_ERROR = `Product variant with barcode: ${TAKEN}, already exists.`

/** Opens the variant's whole form at its own address. */
const openWholeForm = async (router: ReturnType<typeof openPage>) => {
  await act(() =>
    router.navigate("/products/prod_taza/edit-variant?variant_id=variant_taza")
  )
  await waitFor(() => expect(field("sku")).toBeTruthy())
}

const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } })

const closed = () =>
  waitFor(() => expect(document.querySelector("form")).toBeNull())

const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))
  await closed()
}

const codeRow = () =>
  screen.getByText("fields.barcode", { ignore: "label" }).nextElementSibling!
    .textContent

beforeEach(() => {
  queryClient.clear()
  server.saved = []
  server.refusal = null
  server.readMs = 0
  server.gate = null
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
  vi.restoreAllMocks()
})

describe("the codes of a product in one version, from its page", () => {
  it("asks for the barcode alone, focused, with its text selected", async () => {
    server.variant.barcode = "7730001000031"
    openPage()
    await openCode("editBarcode", "barcode")

    expect(fields()).toEqual(["barcode"])
    expect(screen.getByText("products.page.variants.barcodeHint")).toBeTruthy()
    const input = field("barcode")
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 13])
  })

  it("asks for the SKU alone", async () => {
    server.variant.ean = "7730001000031"
    openPage()
    await openCode("editSku", "sku")

    expect(fields()).toEqual(["sku"])
    expect(screen.queryByText("products.page.variants.barcodeHint")).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(field("sku")))
  })

  it("asks for the EAN and the UPC too when they have a value", async () => {
    server.variant.upc = "012345678905"
    openPage()
    await openCode("editBarcode", "barcode")
    expect(fields()).toEqual(["barcode", "upc"])
  })

  it("saves a scanned code once, sends nothing else, and shows it", async () => {
    server.readMs = 20
    const router = openPage()
    await openCode("editBarcode", "barcode")
    type("barcode", " 7730001000031 ")
    // A scanner may end a code with two Enters.
    fireEvent.keyDown(field("barcode"), { key: "Enter" })
    fireEvent.keyDown(field("barcode"), { key: "Enter" })
    await closed()

    expect(server.saved).toEqual([{ barcode: "7730001000031" }])
    expect(router.state.location.pathname).toMatch(/^\/products\/prod_taza\/?$/)
    expect(router.state.location.search).toBe("")
    await waitFor(() => expect(codeRow()).toBe("7730001000031"))
  })

  it("sends only the code that changed", async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: "7730001000031" })
    openPage()
    await openCode("editBarcode", "barcode")
    type("ean", "7730001000048")
    await save()
    expect(server.saved).toEqual([{ ean: "7730001000048" }])
  })

  it("clears a code left empty", async () => {
    server.variant.barcode = "7730001000031"
    openPage()
    await openCode("editBarcode", "barcode")
    type("barcode", "  ")
    await save()
    expect(server.saved).toEqual([{ barcode: null }])
    await waitFor(() => expect(codeRow()).toBe("—"))
  })

  it("closes without a save when nothing changed", async () => {
    openPage()
    await openCode("editSku", "sku")
    fireEvent.keyDown(field("sku"), { key: "Enter" })
    await closed()
    expect(server.saved).toEqual([])
  })

  it.each([
    ["editSku", "sku", "skuTaken", "sku: TAZA-09"],
    ["editBarcode", "barcode", "barcodeTaken", "barcode: TAZA-09"],
    // A server with many stores names the store first.
    ["editBarcode", "barcode", "barcodeTaken", "tenant_id: t_1, barcode: 1"],
  ])(
    "says under the field that another product has it (%s, %s, %s, %s)",
    async (name, code, message, key) => {
      openPage()
      await openCode(name, code)
      type(code, "TAZA-09")
      server.refusal = `Product variant with ${key}, already exists.`
      fireEvent.keyDown(field(code), { key: "Enter" })

      const said = await screen.findByText(`products.page.variants.${message}`)
      expect(field(code).getAttribute("aria-describedby")).toContain(said.id)
      expect(screen.queryByText(/already exists/)).toBeNull()
      // Selected, so the next scan replaces it.
      expect(document.activeElement).toBe(field(code))
      expect(field(code).selectionStart).toBe(0)
      expect(field(code).selectionEnd).toBe(7)

      type(code, "TAZA-10")
      fireEvent.keyDown(field(code), { key: "Enter" })
      await closed()
      expect(server.saved).toEqual([{ [code]: "TAZA-10" }])
    }
  )

  // The form fills in once, so an old copy would show the old code.
  it("opens on what was just saved, even while the page still reads it", async () => {
    openPage()
    await openCode("editSku", "sku")
    type("sku", "TAZA-02")
    server.readMs = 60
    await save()
    await openCode("editSku", "sku")
    expect(field("sku").value).toBe("TAZA-02")
  })
})

describe("the field a scan goes to", () => {
  it.each(["ean", "upc"])(
    "is the %s when the card shows it as the only code",
    async (only) => {
      server.variant[only] = "012345678905"
      openPage()
      await openCode("editBarcode", "barcode")
      expect(document.activeElement).toBe(field(only))

      press(`${FREE}\n`)
      await closed()
      expect(server.saved).toEqual([{ [only]: FREE }])
      await waitFor(() => expect(codeRow()).toBe(FREE))
    }
  )

  it("is the first the card lists", async () => {
    Object.assign(server.variant, { ean: "7730001000031", upc: "0123" })
    openPage()
    await openCode("editBarcode", "barcode")
    expect(document.activeElement).toBe(field("ean"))
  })
})

describe("scans one after the other", () => {
  it.each([0, 1, 5, 13])(
    "saves the second whole when the first is refused after %i of its keys",
    async (typed) => {
      openPage()
      await openCode("editBarcode", "barcode")
      const answer = holdAnswer(TAKEN_ERROR)
      press(`${TAKEN}\n`)
      press(FREE.slice(0, typed))
      await answer()
      press(`${FREE.slice(typed)}\n\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  it("says which code was refused when the next is already in the field", async () => {
    const error = vi.spyOn(toast, "error")
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer(TAKEN_ERROR)
    press(`${TAKEN}\n773`)
    await answer()

    expect(error).toHaveBeenCalledWith("products.page.variants.codeTaken")
    expect(screen.queryByText("products.page.variants.barcodeTaken")).toBeNull()
    expect(field("barcode").value).toBe("773")
    expect(field("barcode").selectionStart).toBe(3)
  })

  it.each([
    ["refused", TAKEN_ERROR, [{ barcode: FREE }]],
    ["saved", null, [{ barcode: TAKEN }, { barcode: FREE }]],
  ])(
    "saves the second when it ends before the first is %s",
    async (_answer, refusal, saved) => {
      openPage()
      await openCode("editBarcode", "barcode")
      const answer = holdAnswer(refusal)
      press(`${TAKEN}\n\n${FREE}\n\n`)
      await answer()
      await closed()
      expect(server.saved).toEqual(saved)
    }
  )

  it("stays open for the second when the first is saved halfway through it", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer()
    press(`${TAKEN}\n${FREE.slice(0, 5)}`)
    await answer()
    expect(field("barcode").value).toBe(FREE.slice(0, 5))
    press(`${FREE.slice(5)}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: TAKEN }, { barcode: FREE }])
  })

  it("never saves the start of a third", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer(TAKEN_ERROR)
    press(`${TAKEN}\n${FREE}\n999`)
    await answer()
    expect(server.saved).toEqual([{ barcode: FREE }])
    expect(field("barcode").value).toBe("999")
  })

  it("goes to the field after a click on save, too", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    type("barcode", TAKEN)
    const answer = holdAnswer(TAKEN_ERROR)
    const button = screen.getByRole("button", { name: "actions.save" })
    button.focus()
    fireEvent.click(button)
    press(FREE.slice(0, 5))
    await answer()
    press(`${FREE.slice(5)}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("saves nothing from a scan that began before the drawer opened", async () => {
    const error = vi.spyOn(toast, "error")
    openPage()
    await clickPencil("editBarcode", "barcode")
    press(`${FREE.slice(9)}\n`)
    await wait(150)
    expect(server.saved).toEqual([])
    expect(field("barcode").value).toBe("")
    expect(error).toHaveBeenCalledWith("products.page.variants.codeNotSaved")

    press(`${FREE}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("stays on the product when the code is the one it has", async () => {
    server.variant.barcode = FREE
    const router = openPage()
    await openCode("editBarcode", "barcode")
    press(`${FREE}\n\n`)
    await closed()
    await wait(30)
    expect(router.state.location.pathname).toMatch(/^\/products\/prod_taza\/?$/)
    expect(server.saved).toEqual([])
  })
})

describe("the small edit, when it can't save or was left", () => {
  it("stays on the product when the save lands after it was left", async () => {
    const router = openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer()
    press(`${FREE}\n`)
    await wait(20)
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    fireEvent.click(
      await screen.findByRole("button", { name: "actions.continue" })
    )
    await closed()
    await answer()
    expect(server.saved).toEqual([{ barcode: FREE }])
    expect(router.state.location.pathname).toMatch(/^\/products\/prod_taza\/?$/)
    await waitFor(() => expect(codeRow()).toBe(FREE))
  })

  it("never shows the server's own words", async () => {
    const error = vi.spyOn(toast, "error")
    openPage()
    await openCode("editBarcode", "barcode")
    server.refusal = "Some new wording"
    press(`${FREE}\n`)
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(error.mock.calls).toEqual([["products.page.variants.codeNotSaved"]])
    // Still there, to save again.
    press("\n")
    await closed()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("opens on a code changed somewhere else", async () => {
    server.variant.barcode = "OLD-1"
    openPage()
    await openCode("editBarcode", "barcode")
    press("\n")
    await closed()

    server.variant = { ...server.variant, barcode: "NEW-1" }
    server.readMs = 60
    await clickPencil("editBarcode", "barcode")
    expect(field("barcode").value).toBe("NEW-1")
  })
})

describe("the whole form of a product in one version", () => {
  it("leaves out the names the merchant never wrote, and leaves them as they are", async () => {
    const router = openPage()
    await openWholeForm(router)

    expect(field("title")).toBeNull()
    expect(screen.queryByText("Default option")).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/Default (variant|option)/)

    type("sku", "TAZA-02")
    await save()
    expect(server.saved).toHaveLength(1)
    expect(server.saved[0]).toMatchObject({ sku: "TAZA-02" })
    expect(server.saved[0]).not.toHaveProperty("title")
    expect(server.saved[0]).not.toHaveProperty("options")
  })

  it("saves when the version has no value for the default option", async () => {
    server.variant.options = []
    await openWholeForm(openPage())
    type("sku", "TAZA-02")
    await save()
    expect(server.saved[0]).toMatchObject({ sku: "TAZA-02" })
    expect(server.saved[0]).not.toHaveProperty("options")
  })

  it("keeps a title the merchant wrote", async () => {
    server.variant.title = "Única"
    await openWholeForm(openPage())
    expect(field("title").value).toBe("Única")
    await save()
    expect(server.saved[0]).toMatchObject({ title: "Única" })
  })

  it("keeps the title and the options of a product with options", async () => {
    server.product = { ...server.product, options: [SIZE] }
    server.variant = {
      ...server.variant,
      options: [{ id: "optval_m", option_id: "opt_size", value: "M" }],
    }
    await openWholeForm(openPage())
    expect(field("title").value).toBe("Default variant")
    await save()
    expect(server.saved[0]).toMatchObject({
      title: "Default variant",
      options: { Talle: "M" },
    })
  })

  it("opens on what was just saved, even while the page still reads it", async () => {
    const router = openPage()
    await openWholeForm(router)
    type("sku", "TAZA-02")
    server.readMs = 60
    await save()
    await openWholeForm(router)
    expect(field("sku").value).toBe("TAZA-02")
  })
})
