// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { getLocaleAmount } from "../../../../lib/money-amount-helpers"
import {
  COLOR,
  DEFAULT_OPTION,
  SIZE,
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

const { prompt, deleteVariant } = vi.hoisted(() => ({
  prompt: vi.fn(async (_: unknown) => true),
  deleteVariant: vi.fn(async (_: unknown) => ({})),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "es" },
  }),
}))

vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medusajs/ui")>()),
  usePrompt: () => prompt,
}))

const { updateVariant } = vi.hoisted(() => ({ updateVariant: vi.fn() }))

vi.mock("../../../../hooks/api/products", () => ({
  useDeleteVariantLazy: () => ({ mutateAsync: deleteVariant }),
  useUpdateProductVariant: () => ({
    mutateAsync: updateVariant,
    isPending: false,
  }),
}))

vi.mock("../../../../components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: { label: string; onClick?: () => void }[] }[]
  }) => (
    <span>
      {groups
        .flatMap((g) => g.actions)
        .map((a) => (
          <button key={a.label} onClick={a.onClick}>
            {a.label}
          </button>
        ))}
    </span>
  ),
}))

afterEach(() => {
  cleanup()
  prompt.mockClear()
  deleteVariant.mockClear()
  updateVariant.mockClear()
})

// Testing Library reads the page's no-break spaces as spaces.
const money = (n: number) =>
  getLocaleAmount(n, "uyu", { wholeWithoutCents: true }).replace(/ /g, " ")

const renderIn = (node: React.ReactNode) =>
  render(
    <MemoryRouter>
      <TooltipProvider>{node}</TooltipProvider>
    </MemoryRouter>
  )

describe("Variantes y precios", () => {
  it("says the options above the rows, leaving out the default one", () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [DEFAULT_OPTION, SIZE] })}
        facts={makeFacts({
          variants: [makeVariant(null, "M"), makeVariant(null, "XL")],
        })}
      />
    )
    const row = document.querySelector<HTMLElement>('[data-part="variant-options"]')!
    expect(within(row).getByText("Talle:")).toBeTruthy()
    expect(within(row).getByText("M")).toBeTruthy()
    expect(within(row).getByText("XL")).toBeTruthy()
    expect(screen.queryByText(/Default option/)).toBeNull()
  })

  it("shows each variant's price and stock, out of stock in words", () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, "M", { inventory_quantity: 6 }),
            makeVariant(null, "XL", { inventory_quantity: 0 }),
          ],
        })}
      />
    )
    expect(screen.getAllByText(money(1290))).toHaveLength(2)
    expect(
      screen.getByText('products.page.variants.inStock {"count":6}')
    ).toBeTruthy()
    expect(screen.getByText("products.page.variants.outOfStock")).toBeTruthy()
  })

  it("says a variant the store doesn't count, or that sells without units", () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, "M", { manage_inventory: false }),
            makeVariant(null, "XL", {
              inventory_quantity: 0,
              allow_backorder: true,
            }),
          ],
        })}
      />
    )
    expect(screen.getByText("products.page.variants.untracked")).toBeTruthy()
    expect(screen.getByText("products.page.variants.backorder")).toBeTruthy()
  })

  it("groups by the first option, open up to 8 variants, and folds on a click", () => {
    renderIn(
      <ProductVariantSection product={makeProduct()} facts={makeFacts()} />
    )

    const group = screen.getByRole("button", { name: /Negro/ })
    expect(group.getAttribute("aria-expanded")).toBe("true")
    expect(
      screen.getByText(/products\.page\.variants\.groupCount \{"count":2\}/)
    ).toBeTruthy()
    expect(
      screen.getByText('products.page.variants.someOut {"count":1}')
    ).toBeTruthy()
    // One XL is the option chip, the other the open group's row.
    expect(screen.getAllByText("XL")).toHaveLength(2)

    fireEvent.click(group)
    expect(group.getAttribute("aria-expanded")).toBe("false")
    expect(screen.getAllByText("XL")).toHaveLength(1)
  })

  it("starts the groups folded above 8 variants", () => {
    const variants = ["S", "M", "L", "XL", "XXL"].flatMap((s) => [
      makeVariant("Negro", s),
      makeVariant("Crudo", s),
    ])
    renderIn(
      <ProductVariantSection
        product={makeProduct()}
        facts={makeFacts({ variants })}
      />
    )
    expect(
      screen
        .getByRole("button", { name: /Crudo/ })
        .getAttribute("aria-expanded")
    ).toBe("false")
  })

  it("says a part's words for a variant with no units while it sells without stock", () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({
          variants: [makeVariant(null, "M", { inventory_quantity: 0 })],
          cover: { row: "En preventa", summary: "x" },
        })}
      />
    )
    expect(screen.getByText("En preventa")).toBeTruthy()
    expect(screen.queryByText("products.page.variants.outOfStock")).toBeNull()
  })

  it("says the part's words only for the variants it covers", () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, "M", { inventory_quantity: 0 }),
            makeVariant(null, "XL", { inventory_quantity: 0 }),
          ],
          cover: {
            row: "En preventa",
            summary: "x",
            variant_ids: ["variant_x_M"],
          },
        })}
      />
    )
    expect(screen.getByText("En preventa")).toBeTruthy()
    expect(screen.getByText("products.page.variants.outOfStock")).toBeTruthy()
  })

  it("shows the offer price with the normal one struck through, and names the offer", () => {
    const sales = new Map([
      [
        "variant_x_M",
        {
          amount: 990,
          offer: "Black Week",
          ends_at: null,
          type: "sale" as const,
        },
      ],
    ])
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({ variants: [makeVariant(null, "M")], sales })}
      />
    )
    expect(screen.getByText(money(990))).toBeTruthy()
    expect(screen.getByText(money(1290)).tagName).toBe("S")
    expect(
      screen.getByText('products.page.variants.sale {"name":"Black Week"}')
    ).toBeTruthy()
  })

  it("edits prices from a pencil, and keeps stock, add and options in the menu", () => {
    renderIn(
      <ProductVariantSection product={makeProduct()} facts={makeFacts()} />
    )
    expect(
      screen
        .getByRole("link", { name: "products.page.variants.editPrices" })
        .getAttribute("href")
    ).toBe("/prices")
    expect(screen.getByText("inventory.stock.action")).toBeTruthy()
    expect(screen.getByText("products.page.variants.addVariant")).toBeTruthy()
    expect(screen.getByText("products.page.variants.editOptions")).toBeTruthy()
  })
})

describe("review fixes", () => {
  it("names every running offer once", () => {
    const sales = new Map([
      [
        "variant_x_M",
        {
          amount: 990,
          offer: "Black Week",
          ends_at: null,
          type: "sale" as const,
        },
      ],
      [
        "variant_x_XL",
        { amount: 990, offer: "Socios", ends_at: null, type: "sale" as const },
      ],
    ])
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({
          variants: [makeVariant(null, "M"), makeVariant(null, "XL")],
          sales,
        })}
      />
    )
    const note = screen.getByText(/products\.page\.variants\.sale/).textContent
    expect(note).toContain("Black Week")
    expect(note).toContain("Socios")
  })

  it("names no offer when none changes what the shopper pays", () => {
    const sales = new Map([
      // A sale above the variant's own price: the shopper pays 1290.
      [
        "variant_x_M",
        {
          amount: 1500,
          offer: "Black Week",
          ends_at: null,
          type: "sale" as const,
        },
      ],
      // Not one of this product's variants.
      [
        "variant_other",
        { amount: 100, offer: "Socios", ends_at: null, type: "sale" as const },
      ],
    ])
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({
          variants: [makeVariant(null, "M"), makeVariant(null, "XL")],
          sales,
        })}
      />
    )
    expect(screen.queryByText(/products\.page\.variants\.sale/)).toBeNull()
  })

  it("shows an override's higher price as the price, with nothing struck", () => {
    const sales = new Map([
      [
        "variant_x_M",
        {
          amount: 1500,
          offer: "Mayoristas",
          ends_at: null,
          type: "override" as const,
        },
      ],
    ])
    const { container } = renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({ variants: [makeVariant(null, "M")], sales })}
      />
    )
    expect(screen.getByText(money(1500))).toBeTruthy()
    expect(container.querySelector("s")).toBeNull()
  })

  it("finds a variant by name or SKU once there are more than 20", () => {
    const sizes = Array.from({ length: 21 }, (_, i) => `T${i}`)
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [SIZE] })}
        facts={makeFacts({ variants: sizes.map((s) => makeVariant(null, s)) })}
      />
    )
    const search = screen.getByRole("searchbox", {
      name: "products.page.variants.search",
    })
    fireEvent.change(search, { target: { value: "T13" } })
    expect(screen.getByText("T13")).toBeTruthy()
    expect(screen.queryByText("T12")).toBeNull()
  })

  it("has no search with 20 variants or fewer", () => {
    renderIn(
      <ProductVariantSection product={makeProduct()} facts={makeFacts()} />
    )
    expect(screen.queryByRole("searchbox")).toBeNull()
  })
})

describe("Precio y stock, for a product in one version", () => {
  const one = (over: Record<string, unknown> = {}) =>
    renderIn(
      <ProductVariantSection
        product={makeProduct({ title: "Taza", options: [DEFAULT_OPTION] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, null, {
              title: "Default variant",
              sku: "TAZA-01",
              inventory_quantity: 14,
              options: [
                { option_id: "opt_default", value: "Default option value" },
              ],
              ...over,
            }),
          ],
        })}
      />
    )

  /** What the row with this label says. */
  const row = (label: string) =>
    screen.getByText(label).nextElementSibling as HTMLElement

  it("shows price, stock and SKU as rows, not a table", () => {
    one()
    expect(screen.getByText("products.page.variants.titleOne")).toBeTruthy()
    expect(
      (screen.getByRole("textbox") as HTMLInputElement).value
    ).toBe("1,290")
    expect(
      screen.getByText('products.page.variants.units {"count":14}')
    ).toBeTruthy()
    expect(screen.getByText("products.page.variants.stocked")).toBeTruthy()
    expect(screen.getByText("TAZA-01")).toBeTruthy()
    expect(
      screen.queryByText("products.page.variants.columns.variant")
    ).toBeNull()
  })

  it("offers to add options", () => {
    one()
    expect(
      screen
        .getByRole("link", { name: "products.page.variants.addOptions" })
        .getAttribute("href")
    ).toBe("/options/manage")
  })

  it("shows the barcode, whichever field holds it", () => {
    for (const field of ["barcode", "ean", "upc"]) {
      one({ [field]: "7730001000031" })
      expect(row("fields.barcode").textContent).toBe("7730001000031")
      cleanup()
    }
  })

  it("shows every different code, saying which is the EAN and the UPC", () => {
    one({ barcode: "TAZA-A", ean: "7730001000031", upc: "012345678905" })
    const codes = [...row("fields.barcode").querySelectorAll("li")]
    expect(codes.map((code) => code.textContent)).toEqual([
      "TAZA-A",
      "fields.ean 7730001000031",
      "fields.upc 012345678905",
    ])
  })

  it("shows a code saved in two fields once", () => {
    one({ barcode: "7730001000031", ean: "7730001000031" })
    expect(row("fields.barcode").textContent).toBe("7730001000031")
  })

  it("shows a dash without a barcode or a SKU", () => {
    one({ sku: null, barcode: null, ean: "", upc: null })
    expect(row("fields.barcode").textContent).toBe("—")
    expect(row("products.page.variants.sku").textContent).toBe("—")
  })

  it("edits the SKU and the barcode from a pencil, each on its own", () => {
    one({ id: "variant_taza" })
    for (const [name, field] of [
      ["editSku", "sku"],
      ["editBarcode", "barcode"],
    ]) {
      const pencil = screen.getByRole("link", {
        name: `products.page.variants.${name}`,
      })
      expect(pencil.getAttribute("href")).toBe(
        `/variant-code?variant_id=variant_taza&field=${field}`
      )
      expect(pencil.textContent).toBe("")
    }
  })

  it("has no pencil to a form while there is no variant", () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [] })}
        facts={makeFacts({ variants: [] })}
      />
    )
    expect(row("fields.barcode").textContent).toBe("—")
    expect(
      screen.queryByRole("link", { name: "products.page.variants.editBarcode" })
    ).toBeNull()
  })
})

describe("Variantes y precios, Companion App table", () => {
  const both = () =>
    renderIn(
      <ProductVariantSection
        product={makeProduct({ options: [COLOR, SIZE] })}
        facts={makeFacts({
          variants: [
            makeVariant("Negro", "M", { inventory_quantity: 8 }),
            makeVariant("Negro", "XL", { inventory_quantity: 30 }),
            makeVariant("Crudo", "M", { inventory_quantity: 12 }),
            makeVariant("Crudo", "XL", { inventory_quantity: 40 }),
          ],
        })}
      />
    )

  it("groups by the other option when it's picked under Agrupar por", () => {
    both()
    expect(screen.getByRole("button", { name: /Negro/ })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Talle" }))
    expect(screen.getByRole("button", { name: /^M/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Negro/ })).toBeNull()
  })

  it("selects a whole group from its checkbox and shows the bulk bar", () => {
    both()
    fireEvent.click(screen.getByRole("checkbox", { name: "Negro" }))
    const bar = document.querySelector<HTMLElement>('[data-part="variant-bulk-bar"]')!
    expect(bar).toBeTruthy()
    expect(within(bar).getByText('products.page.variants.selected {"count":2}')).toBeTruthy()
    expect(
      within(bar)
        .getByRole("link", { name: "products.page.variants.bulk.price" })
        .getAttribute("href")
    ).toBe("/prices")
    fireEvent.click(within(bar).getByText("products.page.variants.bulk.clear"))
    expect(document.querySelector('[data-part="variant-bulk-bar"]')).toBeNull()
  })

  it("marks a variant with 10 units or fewer as low stock", () => {
    both()
    expect(screen.getAllByText("products.page.variants.lowStock")).toHaveLength(1)
  })

  it("links to add variants under the table", () => {
    both()
    expect(
      screen
        .getByRole("link", { name: /products\.page\.variants\.addVariants/ })
        .getAttribute("href")
    ).toBe("/variants/create")
  })
})

describe("Precio y stock, the price field", () => {
  it("saves a changed price on Enter, keeping the variant's other prices", async () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ title: "Taza", options: [DEFAULT_OPTION] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, null, {
              prices: [
                { id: "price_1", amount: 1290, currency_code: "uyu", rules: {} },
                { id: "price_2", amount: 30, currency_code: "usd", rules: {} },
              ],
              options: [{ option_id: "opt_default", value: "Default option value" }],
            }),
          ],
        })}
      />
    )
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.change(input, { target: { value: "1500" } })
    fireEvent.keyDown(input, { key: "Enter" })
    fireEvent.blur(input)
    await vi.waitFor(() => expect(updateVariant).toHaveBeenCalled())
    expect(updateVariant.mock.calls[0][0].prices).toEqual(
      expect.arrayContaining([
        { id: "price_1", amount: 1500, currency_code: "uyu" },
        expect.objectContaining({ id: "price_2", amount: 30, currency_code: "usd" }),
      ])
    )
  })
})

describe("Precio y stock, a product with no price in the store's currency", () => {
  it("shows and saves its own currency's price", async () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({ title: "Asesoría", options: [DEFAULT_OPTION] })}
        facts={makeFacts({
          currency: "usd",
          currencyDisplay: "code",
          variants: [
            makeVariant(null, null, {
              prices: [{ id: "price_usd", amount: 60, currency_code: "usd", rules: {} }],
              options: [{ option_id: "opt_default", value: "Default option value" }],
            }),
          ],
        })}
      />
    )
    expect(screen.getByText("USD")).toBeTruthy()
    const input = screen.getByRole("textbox") as HTMLInputElement
    expect(input.value).toBe("60")
    fireEvent.change(input, { target: { value: "75" } })
    fireEvent.blur(input)
    await vi.waitFor(() => expect(updateVariant).toHaveBeenCalled())
    expect(updateVariant.mock.calls[0][0].prices).toEqual([
      { id: "price_usd", amount: 75, currency_code: "usd" },
    ])
  })
})

describe("Precio y stock, a price typed with the locale's marks", () => {
  it("reads 1.600 in Spanish as one thousand six hundred, not 1.6", async () => {
    updateVariant.mockClear()
    renderIn(
      <ProductVariantSection
        product={makeProduct({ title: "Taza", options: [DEFAULT_OPTION] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, null, {
              prices: [{ id: "price_1", amount: 1290, currency_code: "uyu", rules: {} }],
              options: [{ option_id: "opt_default", value: "Default option value" }],
            }),
          ],
        })}
      />
    )
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.change(input, { target: { value: "1.600" } })
    fireEvent.blur(input)
    await vi.waitFor(() => expect(updateVariant).toHaveBeenCalled())
    expect(updateVariant.mock.calls[0][0].prices).toEqual([
      { id: "price_1", amount: 1600, currency_code: "uyu" },
    ])
  })

  it("saves nothing for text that isn't an amount", async () => {
    updateVariant.mockClear()
    renderIn(
      <ProductVariantSection
        product={makeProduct({ title: "Taza", options: [DEFAULT_OPTION] })}
        facts={makeFacts({
          variants: [
            makeVariant(null, null, {
              options: [{ option_id: "opt_default", value: "Default option value" }],
            }),
          ],
        })}
      />
    )
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.change(input, { target: { value: "gratis" } })
    fireEvent.blur(input)
    await new Promise((r) => setTimeout(r, 0))
    expect(updateVariant).not.toHaveBeenCalled()
  })
})

describe("a variant's menu", () => {
  it("names the product in the delete prompt of its one version", async () => {
    renderIn(
      <ProductVariantSection
        product={makeProduct({
          title: "Taza",
          options: [DEFAULT_OPTION, SIZE],
        })}
        facts={makeFacts({
          variants: [
            makeVariant(null, "M", { title: "Default variant" }),
            makeVariant(null, "XL"),
          ],
        })}
      />
    )
    fireEvent.click(screen.getAllByText("actions.delete")[0])
    await vi.waitFor(() => expect(prompt).toHaveBeenCalled())
    expect(JSON.stringify(prompt.mock.calls[0][0])).toContain("Taza")
  })
})
