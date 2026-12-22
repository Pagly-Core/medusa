// @vitest-environment jsdom
import { TooltipProvider, toast } from "@medusajs/ui"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  act,
  cleanup,
  createEvent,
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
  /** Every save asked for, refused ones too. */
  asked: 0,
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
            server.asked++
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

const openPage = (at = "/products/prod_taza") => {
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
    { initialEntries: [at] }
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

/** Opens the drawer behind a pencil, with its first field focused. */
const openCode = async (name: string, first: string) => {
  await waitFor(() => expect(pencil(name)).toBeTruthy())
  fireEvent.click(pencil(name))
  await waitFor(() => expect(field(first)).toBeTruthy())
}

let clock = 0

/** What ends a part of a GS1 code: a scanner sends it as Ctrl+]. */
const GS = "\x1d"

/**
 * Presses keys `gap` ms apart, on whatever has the focus and over what is
 * selected: a scanner's by default, a person's from 50 ms.
 */
const press = (keys: string, gap = 5) => {
  for (const char of keys) {
    const key = { "\n": "Enter", "\t": "Tab", [GS]: "]" }[char] ?? char
    const input = document.activeElement as HTMLInputElement
    const event = createEvent.keyDown(input, { key, ctrlKey: char === GS })
    Object.defineProperty(event, "timeStamp", { value: (clock += gap) })
    const isTyped = fireEvent(input, event)
    if (isTyped && key === char && input instanceof HTMLInputElement) {
      const [start, end] = [input.selectionStart!, input.selectionEnd!]
      const value = input.value.slice(0, start) + key + input.value.slice(end)
      fireEvent.input(input, { target: { value } })
      input.setSelectionRange(start + 1, start + 1)
    }
  }
}

/** Presses a key that writes nothing. */
const hold = (key: string, gap = 5) => {
  const event = createEvent.keyDown(document.activeElement!, { key })
  Object.defineProperty(event, "timeStamp", { value: (clock += gap) })
  fireEvent(document.activeElement!, event)
}

/** Clicks into a field, where the browser leaves the caret. */
const clickAt = (name: string, caret: number) => {
  field(name).focus()
  field(name).setSelectionRange(caret, caret)
  fireEvent.click(field(name))
}

const selection = (name: string) => [
  field(name).selectionStart,
  field(name).selectionEnd,
]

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
const EAN = "7730001000015"
const UPC = "012345678905"
const NOT_SAVED = ["products.page.variants.codeNotSaved"]
/** Asked before a code that may not be what was scanned is saved. */
const UNSURE = ["products.page.variants.codeUnsure"]
const LONG = ["products.page.variants.codeLong"]
/** The scan began before the edit was there. */
const EARLY = ["products.page.variants.codeEarly"]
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

/** Clicks "Guardar" some time after the last key. */
const clickSave = (gap: number) => {
  const stamp = (event: Event) =>
    Object.defineProperty(event, "timeStamp", { value: (clock += gap) })
  document.addEventListener("submit", stamp, { capture: true, once: true })
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))
}

const codeRow = () =>
  screen.getByText("fields.barcode", { ignore: "label" }).nextElementSibling!
    .textContent

beforeEach(() => {
  queryClient.clear()
  server.saved = []
  server.asked = 0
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
  it.each([
    ["ean", EAN],
    ["upc", UPC],
  ])(
    "is the %s when the card shows it as the only code",
    async (only, code) => {
      server.variant[only] = "A-1"
      openPage()
      await openCode("editBarcode", "barcode")
      expect(document.activeElement).toBe(field(only))

      press(`${code}\n`)
      await closed()
      expect(server.saved).toEqual([{ [only]: code }])
      await waitFor(() => expect(codeRow()).toBe(code))
    }
  )

  it("keeps a code that isn't an EAN out of the EAN", async () => {
    server.variant.ean = EAN
    openPage()
    await openCode("editBarcode", "barcode")
    press(`${FREE}\n`)
    await closed()
    expect(server.saved).toEqual([{ ean: null, barcode: FREE }])
    await waitFor(() => expect(codeRow()).toBe(FREE))
  })

  it("follows the code to the barcode for the next scan", async () => {
    server.variant.ean = EAN
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer()
    press("CAJA-0007\n")
    press("7730001000022\n")
    await answer()
    await closed()
    expect(server.saved).toEqual([
      { ean: null, barcode: "CAJA-0007" },
      { barcode: "7730001000022" },
    ])
  })

  it("is the first the card lists", async () => {
    Object.assign(server.variant, { ean: "7730001000031", upc: "0123" })
    openPage()
    await openCode("editBarcode", "barcode")
    expect(document.activeElement).toBe(field("ean"))
  })
})

describe("a scan replaces, typing edits", () => {
  it.each([
    ["editBarcode", "barcode"],
    ["editSku", "sku"],
  ])("replaces the code wherever the caret is (%s)", async (name, code) => {
    server.variant[code] = TAKEN
    openPage()
    await openCode(name, code)
    clickAt(code, 7)
    clickAt(code, 7)
    expect(selection(code)).toEqual([7, 7])

    press(`${FREE}\n`)
    await closed()
    expect(server.saved).toEqual([{ [code]: FREE }])
  })

  it.each([
    [1, 200],
    [9, 200],
    [12, 450],
  ])(
    "takes the whole scan when the scanner stalls after %i keys for %i ms",
    async (at, stall) => {
      server.variant.barcode = TAKEN
      openPage()
      await openCode("editBarcode", "barcode")
      clickAt("barcode", 7)
      clickAt("barcode", 7)
      press(FREE.slice(0, at))
      press(FREE[at], stall)
      press(`${FREE.slice(at + 1)}\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  it.each(["\n", "\n\n", "\t"])(
    "saves nothing, and says why, when it stalls for longer (%j)",
    async (end) => {
      const error = vi.spyOn(toast, "error")
      server.variant.barcode = TAKEN
      openPage()
      await openCode("editBarcode", "barcode")
      press(FREE.slice(0, 3))
      press(FREE[3], 600)
      press(`${FREE.slice(4)}${end}`)
      await wait(30)
      expect(server.asked).toBe(0)
      // In view and selected: saved again as it is, or scanned again.
      expect(field("barcode").value).toBe(FREE)
      expect(selection("barcode")).toEqual([0, FREE.length])
      expect(error.mock.calls).toEqual([UNSURE])

      press(`${FREE}\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  /** What somebody does while the scanner stalls, and how the browser does it. */
  const BREAKS: [string, () => void][] = [
    ["a click", () => clickAt("barcode", 3)],
    ["two clicks", () => [3, 3].forEach((at) => clickAt("barcode", at))],
    [
      "Home",
      () => {
        fireEvent.keyDown(field("barcode"), { key: "Home" })
        field("barcode").setSelectionRange(0, 0)
      },
    ],
    [
      "Backspace",
      () => {
        const { value } = field("barcode")
        fireEvent.keyDown(field("barcode"), { key: "Backspace" })
        fireEvent.input(field("barcode"), {
          target: { value: value.slice(0, -1) },
        })
      },
    ],
  ]

  it.each(
    BREAKS.flatMap(([what, act]) =>
      [1, 5, 13].map((at) => [what, at, act] as const)
    )
  )(
    "saves nothing, and says why, when it stalls and there is %s after %i keys",
    async (_what, at, act) => {
      const error = vi.spyOn(toast, "error")
      server.variant.barcode = TAKEN
      openPage()
      await openCode("editBarcode", "barcode")
      press(FREE.slice(0, at))
      act()
      press(FREE[at], 3000)
      press(`${FREE.slice(at + 1)}\n\n`)
      await wait(30)
      expect(server.asked).toBe(0)
      expect(error.mock.calls).toEqual([UNSURE])

      press(`${FREE}\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  it("saves neither field when half of it goes to each", async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: EAN })
    openPage()
    await openCode("editBarcode", "barcode")
    press(FREE.slice(0, 7))
    clickAt("ean", 0)
    press(FREE[7], 900)
    press(`${FREE.slice(8)}\n`)
    await wait(30)
    expect(server.asked).toBe(0)
  })

  it.each([
    ["4 digits", "7730"],
    ["8 digits", "77301234"],
    ["a whole code", "7730123456783"],
  ])("replaces %s somebody typed before it", async (_what, typed) => {
    openPage()
    await openCode("editBarcode", "barcode")
    press(typed, 150)
    press(EAN[0], 4000)
    press(`${EAN.slice(1)}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: EAN }])
  })

  it("replaces the barcode scanned before it, when that sends no Enter", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    press(EAN)
    press("7", 4000)
    press("730001000022")
    await save()
    expect(server.saved).toEqual([{ barcode: "7730001000022" }])
  })

  it("saves the barcode and the EAN, each scanned with no Enter", async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: EAN })
    openPage()
    await openCode("editBarcode", "barcode")
    press(UPC)
    clickAt("ean", 0)
    press("7", 2000)
    press("730001000022")
    await save()
    expect(server.saved).toEqual([{ barcode: UPC, ean: "7730001000022" }])
  })

  it("keeps what was typed in one field when the other is scanned", async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: EAN })
    openPage()
    await openCode("editBarcode", "barcode")
    press("CAJA-7", 150)
    clickAt("ean", 0)
    press("7", 900)
    press("730001000022\n")
    await closed()
    expect(server.saved).toEqual([{ barcode: "CAJA-7", ean: "7730001000022" }])
  })

  it("is not capitals somebody types, with Shift close before each", async () => {
    openPage()
    await openCode("editSku", "sku")
    clickAt("sku", 7)
    clickAt("sku", 7)
    for (const char of "AZULXL") {
      hold("Shift", 80)
      press(char, 35)
    }
    press("\n", 300)
    await closed()
    expect(server.saved).toEqual([{ sku: "TAZA-01AZULXL" }])
  })

  it.each(["Shift", "Control", "Alt"])(
    "is whole when %s was pressed long before it",
    async (key) => {
      server.variant.barcode = TAKEN
      openPage()
      await openCode("editBarcode", "barcode")
      hold(key)
      press(FREE[0], 800)
      press(`${FREE.slice(1)}\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  it("takes a GS1 code whole, over its separators", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    press(`010773000100001510LOTE99${GS}17261231\n`)
    await closed()
    expect(server.saved).toEqual([
      { barcode: "010773000100001510LOTE9917261231" },
    ])
  })

  it("is saved whole by a click, when the scanner sends no Enter", async () => {
    server.variant.barcode = TAKEN
    openPage()
    await openCode("editBarcode", "barcode")
    clickAt("barcode", 7)
    clickAt("barcode", 7)
    press(FREE)
    await save()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("is not four quick keys of somebody's", async () => {
    server.variant.barcode = "77"
    openPage()
    await openCode("editBarcode", "barcode")
    clickAt("barcode", 2)
    clickAt("barcode", 2)
    press("3000", 30)
    press("\n", 100)
    await closed()
    expect(server.saved).toEqual([{ barcode: "773000" }])
  })

  it("replaces a refused code after a click into it", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    server.refusal = TAKEN_ERROR
    press(`${TAKEN}\n`)
    await screen.findByText("products.page.variants.barcodeTaken")
    clickAt("barcode", 3)
    clickAt("barcode", 3)
    press(`${FREE}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("ends a scan with Tab, too", async () => {
    server.variant.barcode = TAKEN
    openPage()
    await openCode("editBarcode", "barcode")
    clickAt("barcode", 2)
    clickAt("barcode", 2)
    press(`${FREE}\t`)
    await closed()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("selects all on the first click, and leaves the caret on the second", async () => {
    server.variant.barcode = "7730"
    openPage()
    await openCode("editBarcode", "barcode")
    clickAt("barcode", 2)
    expect(selection("barcode")).toEqual([0, 4])
    clickAt("barcode", 2)
    expect(selection("barcode")).toEqual([2, 2])

    press("9\n", 200)
    await closed()
    expect(server.saved).toEqual([{ barcode: "77930" }])
  })

  it("selects all again on the first click after a refusal", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    clickAt("barcode", 0)
    server.refusal = TAKEN_ERROR
    press(`${TAKEN}\n`)
    await screen.findByText("products.page.variants.barcodeTaken")
    clickAt("barcode", 3)
    expect(selection("barcode")).toEqual([0, TAKEN.length])
  })

  it("replaces the one code the card shows in every field that has it", async () => {
    Object.assign(server.variant, { barcode: TAKEN, ean: TAKEN })
    openPage()
    await openCode("editBarcode", "barcode")
    expect(fields()).toEqual(["barcode"])
    press(`${EAN}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: EAN, ean: EAN }])
    await waitFor(() => expect(codeRow()).toBe(EAN))
  })

  it("leaves no old code behind when the new one isn't an EAN", async () => {
    Object.assign(server.variant, { barcode: EAN, ean: EAN })
    openPage()
    await openCode("editBarcode", "barcode")
    press("CAJA-0007\n")
    await closed()
    expect(server.saved).toEqual([{ barcode: "CAJA-0007", ean: null }])
    await waitFor(() => expect(codeRow()).toBe("CAJA-0007"))
  })

  it("says it under the one field when another product has its EAN", async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: "A-1" })
    openPage()
    await openCode("editBarcode", "barcode")
    server.refusal = `Product variant with ean: ${EAN}, already exists.`
    press(`${EAN}\n`)
    await screen.findByText("products.page.variants.barcodeTaken")
  })

  it("moves to the field another product has the code of", async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: "7730001000031" })
    openPage()
    await openCode("editBarcode", "barcode")
    type("ean", TAKEN)
    server.refusal = `Product variant with ean: ${TAKEN}, already exists.`
    press("\n", 200)
    await screen.findByText("products.page.variants.barcodeTaken")
    expect(document.activeElement).toBe(field("ean"))
    expect(selection("ean")).toEqual([0, TAKEN.length])
  })
})

describe("a code it isn't sure of", () => {
  /** Ends an entry it can't be sure of, and what the field shows then. */
  const CASES: [string, () => void, Record<string, string>][] = [
    [
      "a scan corrected by hand",
      () => {
        press("CAJA-0007")
        clickAt("barcode", 0)
        clickAt("barcode", 9)
        press("8", 900)
      },
      { barcode: "CAJA-00078" },
    ],
    [
      "a code of the merchant's own in one field, and a scan in the other",
      () => {
        press("CAJA-0007")
        clickAt("ean", 0)
        press("7", 2000)
        press("730001000022")
      },
      { barcode: "CAJA-0007", ean: "7730001000022" },
    ],
    [
      "one digit put right, and a scan in the other field",
      () => {
        clickAt("barcode", 0)
        clickAt("barcode", 3)
        press("2", 900)
        clickAt("ean", 0)
        press("7", 2000)
        press("730001000022")
      },
      { barcode: "A-12", ean: "7730001000022" },
    ],
  ]

  const openBoth = async () => {
    Object.assign(server.variant, { barcode: "A-1", ean: EAN })
    openPage()
    await openCode("editBarcode", "barcode")
  }

  it.each(CASES)(
    "says why, and the same click on save saves it (%s)",
    async (_what, enter, saved) => {
      const error = vi.spyOn(toast, "error")
      await openBoth()
      enter()
      clickSave(900)
      expect(error.mock.calls).toEqual([UNSURE])
      // The second click of a double one isn't an answer.
      clickSave(150)
      await wait(30)
      expect(server.asked).toBe(0)

      clickSave(900)
      await closed()
      expect(server.saved).toEqual([saved])
      expect(error).toHaveBeenCalledTimes(1)
    }
  )

  it.each(CASES)(
    "says why, and Enter saves it, but not a scanner's second one (%s)",
    async (_what, enter, saved) => {
      await openBoth()
      enter()
      press("\n\n")
      await wait(30)
      expect(server.asked).toBe(0)
      press("\n", 900)
      await closed()
      expect(server.saved).toEqual([saved])
    }
  )

  it("takes the next scan with no question", async () => {
    const error = vi.spyOn(toast, "error")
    await openBoth()
    press("CAJA-0007")
    press("C", 900)
    press("AJA-0008\n")
    expect(error.mock.calls).toEqual([UNSURE])
    press(`${UPC}\n`, 5)
    await closed()
    expect(server.saved).toEqual([{ barcode: UPC }])
    expect(error).toHaveBeenCalledTimes(1)
  })

  it("asks again when it is changed to another it isn't sure of", async () => {
    const error = vi.spyOn(toast, "error")
    await openBoth()
    for (let i = 0; i < 2; i++) {
      press("CAJA-0007", 5)
      press("C", 900)
      press("AJA-0008\n")
    }
    await wait(30)
    expect(error.mock.calls).toEqual([UNSURE, UNSURE])
    expect(server.asked).toBe(0)
  })

  it("stays open with it when the save before it lands", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer()
    press(`${TAKEN}\n`)
    press("CAJA-0007")
    press("C", 900)
    press("AJA-0008\n")
    await answer()
    expect(field("barcode").value).toBe("CAJA-0007CAJA-0008")
    expect(server.saved).toEqual([{ barcode: TAKEN }])
  })

  it.each([
    ["scanned", 5],
    ["typed", 150],
  ])("asks once before more than 14 digits are saved, %s", async (_h, gap) => {
    const error = vi.spyOn(toast, "error")
    openPage()
    await openCode("editBarcode", "barcode")
    press("773000100001577\n", gap)
    await wait(30)
    expect(server.asked).toBe(0)
    expect(error.mock.calls).toEqual([LONG])
    const dismiss = vi.spyOn(toast, "dismiss")
    press("\n", 900)
    await closed()
    // Its message goes, as it is saved now.
    expect(dismiss).toHaveBeenCalledWith(error.mock.results[0].value)
    expect(server.saved).toEqual([{ barcode: "773000100001577" }])
  })

  it("never asks about a long code it already had", async () => {
    Object.assign(server.variant, { barcode: "773000100001577", ean: EAN })
    openPage()
    await openCode("editBarcode", "barcode")
    type("ean", "7730001000022")
    await save()
    expect(server.saved).toEqual([{ ean: "7730001000022" }])
  })

  it.each([
    ["editBarcode", "barcode", "77300010000157"],
    ["editBarcode", "barcode", "LOTE-773000100001577"],
    ["editSku", "sku", "773000100001577"],
  ])("never asks for a code of 14, with letters, or a SKU", async (...args) => {
    const [name, code, value] = args
    openPage()
    await openCode(name, code)
    press(`${value}\n`)
    await closed()
    expect(server.saved).toEqual([{ [code]: value }])
  })
})

describe("scans one after the other", () => {
  it.each([
    [0, 5],
    [1, 5],
    [5, 5],
    [13, 5],
    [1, 90],
    [5, 90],
  ])(
    "saves the second whole when the first is refused after %i of its keys, %i ms apart",
    async (typed, gap) => {
      openPage()
      await openCode("editBarcode", "barcode")
      const answer = holdAnswer(TAKEN_ERROR)
      press(`${TAKEN}\n`, gap)
      press(FREE.slice(0, typed), gap)
      await answer()
      press(`${FREE.slice(typed)}\n\n`, gap)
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

  it.each([
    ["saved", null, [{ barcode: "7730" }, { barcode: "7730001" }]],
    [
      "refused",
      "Product variant with barcode: 7730, already exists.",
      [{ barcode: "7730001" }],
    ],
  ])(
    "keeps the end of a code that begins with the one just %s",
    async (_answer, refusal, saved) => {
      openPage()
      await openCode("editBarcode", "barcode")
      const answer = holdAnswer(refusal)
      press("7730\n7730")
      await answer()
      press("001\n")
      await closed()
      expect(server.saved).toEqual(saved)
    }
  )

  it("saves the code it opened on, scanned after another was saved", async () => {
    server.variant.barcode = FREE
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer()
    press(`${TAKEN}\n${FREE.slice(0, 5)}`)
    await answer()
    press(`${FREE.slice(5)}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: TAKEN }, { barcode: FREE }])
  })

  it("asks once for a refused code sent with two Enters", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer(TAKEN_ERROR)
    press(`${TAKEN}\n\n`)
    await answer()
    expect(server.asked).toBe(1)
    expect(screen.getByText("products.page.variants.barcodeTaken")).toBeTruthy()
  })

  it("keeps the last of three scans when it is the one being saved", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    const answer = holdAnswer()
    press(`${TAKEN}\n${FREE}\n${TAKEN}\n`)
    await answer()
    await closed()
    expect(server.saved).toEqual([{ barcode: TAKEN }])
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

describe("keys pressed while the drawer opens", () => {
  /** Presses `early` before the drawer is there, and waits for it. */
  const openWith = async (early: string) => {
    server.readMs = 40
    await waitFor(() => expect(pencil("editBarcode")).toBeTruthy())
    fireEvent.click(pencil("editBarcode"))
    expect(field("barcode")).toBeNull()
    press(early)
    await waitFor(() => expect(field("barcode")).toBeTruthy())
    server.readMs = 0
  }

  it.each([5, 90, 600, 3000])(
    "never saves the end of a scan %i ms a key, says so, and takes the next",
    async (gap) => {
      const error = vi.spyOn(toast, "error")
      openPage()
      await openWith(FREE.slice(0, 6))
      expect(error.mock.calls).toEqual([EARLY])
      press(`${FREE.slice(6)}\n`, gap)
      press("\n")
      await wait(30)
      expect(server.asked).toBe(0)
      expect(error.mock.calls).toEqual([EARLY, UNSURE])

      press(`${FREE}\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  it.each([5, 90, 3000])(
    "never saves the end of a scan %i ms a key that began as the page loaded",
    async (gap) => {
      const error = vi.spyOn(toast, "error")
      server.readMs = 40
      openPage(
        "/products/prod_taza/variant-code?variant_id=variant_taza&field=barcode"
      )
      press(FREE.slice(0, 6))
      expect(field("barcode")).toBeNull()
      await waitFor(() => expect(field("barcode")).toBeTruthy())
      server.readMs = 0
      press(`${FREE.slice(6)}\n`, gap)
      await wait(30)
      expect(server.asked).toBe(0)
      expect(error.mock.calls).toEqual([EARLY, UNSURE])

      press(`${FREE}\n`)
      await closed()
      expect(server.saved).toEqual([{ barcode: FREE }])
    }
  )

  it("takes the first scan when the page is opened at its address", async () => {
    openPage(
      "/products/prod_taza/variant-code?variant_id=variant_taza&field=barcode"
    )
    await waitFor(() => expect(field("barcode")).toBeTruthy())
    press(`${FREE}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it("never saves the end of a scan that sends no Enter", async () => {
    openPage()
    await openWith(FREE.slice(0, 6))
    press(FREE.slice(6))
    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))
    await wait(30)
    expect(server.asked).toBe(0)

    press(FREE)
    await save()
    expect(server.saved).toEqual([{ barcode: FREE }])
  })

  it.each([
    ["all of it was early", `${FREE}\n`],
    ["only its Enter wasn't", FREE],
  ])("takes the next scan when %s", async (_what, early) => {
    const error = vi.spyOn(toast, "error")
    openPage()
    await openWith(early)
    expect(error.mock.calls).toEqual([EARLY])
    // The scanner's Enter doesn't close it: it comes right after.
    clock = performance.now()
    press("\n")
    await wait(30)
    expect(field("barcode")).toBeTruthy()

    press(`${EAN}\n`)
    await closed()
    expect(server.saved).toEqual([{ barcode: EAN }])
  })

  it("says so when the scan's Enter clicked the pencil again", async () => {
    const error = vi.spyOn(toast, "error")
    server.readMs = 40
    openPage()
    await waitFor(() => expect(pencil("editBarcode")).toBeTruthy())
    fireEvent.click(pencil("editBarcode"), { detail: 1 })
    press(`${FREE}\n`)
    fireEvent.click(pencil("editBarcode"), { detail: 0 })
    await waitFor(() => expect(field("barcode")).toBeTruthy())
    expect(error.mock.calls).toEqual([EARLY])
  })

  it("never holds back a paste or a shortcut", async () => {
    openPage()
    await openWith("7")
    expect(
      fireEvent.keyDown(field("barcode"), { key: "v", ctrlKey: true })
    ).toBe(true)
    expect(
      fireEvent.keyDown(field("barcode"), { key: "v", metaKey: true })
    ).toBe(true)
    expect(fireEvent.keyDown(field("barcode"), { key: "Shift" })).toBe(true)
  })

  it("takes every key typed as soon as it opens", async () => {
    openPage()
    await openCode("editBarcode", "barcode")
    press("48210", 60)
    expect(field("barcode").value).toBe("48210")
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
    expect(error.mock.calls).toEqual([NOT_SAVED])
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
    await openCode("editBarcode", "barcode")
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
