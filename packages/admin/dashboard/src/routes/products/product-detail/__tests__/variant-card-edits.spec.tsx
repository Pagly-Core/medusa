// @vitest-environment jsdom
import { I18nProvider, TooltipProvider } from "@medusajs/ui"
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  VARIANT_EDITS_KEY,
  type VariantSaveSection,
} from "../../../../lib/variant-edits"
import { makeFacts, makeProduct, makeVariant } from "../__fixtures__/product"
import { ProductVariantSection } from "../components/product-variant-section"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
})

const { prompt } = vi.hoisted(() => ({
  prompt: vi.fn(async (_: unknown) => true),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => {
      const name = key.replace("products.page.variants.", "")
      return values ? `${name} ${Object.values(values).join(" ")}` : name
    },
    i18n: { language: "es" },
  }),
}))
vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medusajs/ui")>()),
  usePrompt: () => prompt,
}))
vi.mock("../../../../hooks/api/products", () => ({
  useDeleteVariantLazy: () => ({ mutateAsync: vi.fn() }),
  useUpdateProductVariant: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
const { sells } = vi.hoisted(() => ({
  sells: {
    store: {
      default_location_id: "sloc_shop",
      default_sales_channel_id: "sc_web",
    } as Record<string, unknown>,
    stock_locations: [] as Record<string, unknown>[],
    asked: false,
  },
}))
vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({ store: sells.store }),
}))
vi.mock("../../../../hooks/api/stock-locations", () => ({
  useStockLocations: (_: unknown, options: { enabled: boolean }) => {
    sells.asked ||= options.enabled
    return options.enabled ? { stock_locations: sells.stock_locations } : {}
  },
}))
vi.mock("../../../../components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: { label: string; to?: string }[] }[]
  }) => (
    <ul>
      {groups
        .flatMap((g) => g.actions)
        .filter((a) => a.to)
        .map((a) => (
          <li key={a.label}>{`${a.label} > ${a.to}`}</li>
        ))}
    </ul>
  ),
}))

const save = vi.fn(
  async (_id: string, _change: unknown): Promise<unknown> => undefined
)
let bar: VariantSaveSection

const SIZES = ["18", "20"]
const METALS = ["Plata", "Oro"]
const option = (id: string, title: string, values: string[]) => ({
  id,
  title,
  values: values.map((value, rank) => ({ id: `val_${value}`, value, rank })),
})
const product = makeProduct({
  title: "Anillo Umbra",
  options: [option("t", "Talle", SIZES), option("m", "Metal", METALS)],
})
const variants = SIZES.flatMap((size) =>
  METALS.map((metal) =>
    makeVariant(null, null, {
      id: `${size}-${metal}`,
      title: `${size} / ${metal}`,
      sku: `UMB-${metal}-${size}`,
      prices: [
        {
          amount: metal === "Oro" ? 68900 : 12900,
          currency_code: "uyu",
          rules: {},
        },
      ],
      options: [
        { option_id: "t", value: size },
        { option_id: "m", value: metal },
      ],
    })
  )
)

const page = (over: { product?: unknown; variants?: unknown[] } = {}) => (
  <I18nProvider locale="es-UY">
    <MemoryRouter>
      <TooltipProvider>
        <ProductVariantSection
          product={(over.product ?? product) as never}
          facts={makeFacts({ variants: (over.variants ?? variants) as never })}
        />
      </TooltipProvider>
    </MemoryRouter>
  </I18nProvider>
)

beforeEach(() => {
  ;(globalThis as Record<string, unknown>)[VARIANT_EDITS_KEY] = {
    SaveSection: (section: VariantSaveSection) => {
      bar = section
      return null
    },
  }
})
afterEach(() => {
  cleanup()
  delete (globalThis as Record<string, unknown>)[VARIANT_EDITS_KEY]
  save.mockReset()
  save.mockResolvedValue(undefined)
  prompt.mockClear()
  sells.stock_locations = []
  sells.asked = false
  prompt.mockResolvedValue(true)
})

const button = (name: string | RegExp) => screen.getByRole("button", { name })
const field = (name: string | RegExp) =>
  screen.getByRole<HTMLInputElement>("textbox", { name })
const press = (input: HTMLElement, key: string) =>
  fireEvent.keyDown(input, { key })
const enter = (input: HTMLElement, text: string) => {
  fireEvent.change(input, { target: { value: text } })
  press(input, "Enter")
}
const cells = (cell: string) => [
  ...document.querySelectorAll<HTMLInputElement>(`[data-cell="${cell}"]`),
]
const add22 = () => {
  fireEvent.click(button("addValue talle"))
  enter(field("addValue talle"), "22")
}
const pressSave = async () => {
  let saved: void | false = undefined
  await act(async () => {
    saved = await bar.onSave(save as never)
  })
  return saved
}

describe("Variantes y precios, changed where they are", () => {
  it("takes a size from its option, and makes its rows with their siblings' prices", () => {
    render(page())
    expect(bar.dirty).toBe(false)
    fireEvent.click(button("addValue talle"))
    const typing = field("addValue talle")
    expect(document.activeElement).toBe(typing)
    // The series goes on.
    expect(button("22")).toBeTruthy()
    expect(button("24")).toBeTruthy()

    enter(typing, "22")
    expect(cells("price").map((input) => input.value)).toEqual([
      "12.900",
      "68.900",
    ])
    expect(document.activeElement).toBe(typing)
    expect(typing.value).toBe("")
    expect(bar.dirty).toBe(true)

    fireEvent.click(button("24"))
    expect(cells("price")).toHaveLength(4)
    enter(typing, "22")
    expect(cells("price")).toHaveLength(4)

    fireEvent.blur(typing)
    expect(screen.queryByRole("textbox", { name: "addValue talle" })).toBeNull()
  })

  it("keeps what was typed when the field is left, and drops it on Escape", () => {
    render(page())
    fireEvent.click(button("addValue talle"))
    fireEvent.change(field("addValue talle"), { target: { value: "22" } })
    press(field("addValue talle"), "Escape")
    expect(bar.dirty).toBe(false)

    fireEvent.click(button("addValue talle"))
    fireEvent.change(field("addValue talle"), { target: { value: "22" } })
    fireEvent.blur(field("addValue talle"))
    expect(cells("price")).toHaveLength(2)
  })

  it("takes a list, pasted or typed", () => {
    render(page())
    fireEvent.click(button("addValue metal"))
    const typing = field("addValue metal")
    const paste = createEvent.paste(typing, {
      clipboardData: { getData: () => "Vermeil\nPlatino" },
    })
    fireEvent(typing, paste)
    expect(paste.defaultPrevented).toBe(true)
    expect(cells("price")).toHaveLength(4)
    fireEvent.change(typing, { target: { value: "Cobre," } })
    expect(typing.value).toBe("")
    expect(cells("price")).toHaveLength(6)
  })

  it("fills a new group from one field, and Enter goes to the next row", () => {
    render(page())
    add22()
    enter(field("stockOfAll 22"), "5")
    expect(cells("stock").map((input) => input.value)).toEqual(["5", "5"])
    fireEvent.change(field("priceOfAll 22"), { target: { value: "20.000" } })
    fireEvent.blur(field("priceOfAll 22"))
    expect(cells("price").map((input) => input.value)).toEqual([
      "20.000",
      "20.000",
    ])
    const [first, second] = cells("sku")
    first.focus()
    enter(first, "UMB-PL-22")
    expect(document.activeElement).toBe(second)
  })

  it("says which group and which rows are new", () => {
    render(page())
    add22()
    expect(within(button(/^22/)).getByText("new")).toBeTruthy()
    fireEvent.click(button("addValue metal"))
    enter(field("addValue metal"), "Vermeil")
    expect(within(button(/^18/)).getByText("newCount 1")).toBeTruthy()
    expect(within(button(/^22/)).getByText(/groupCount 3$/)).toBeTruthy()
  })

  it("leaves a combination out, and offers it below", () => {
    render(page())
    expect(screen.queryByText(/^missing/)).toBeNull()
    add22()
    fireEvent.click(button("skip 22 · Oro"))
    expect(cells("price")).toHaveLength(1)
    expect(screen.getByText("missing 1")).toBeTruthy()
    fireEvent.click(button("addMissing"))
    expect(cells("price").map((input) => input.value)).toEqual([
      "12.900",
      "68.900",
    ])
  })

  it("saves it all at once, and is as before when it is saved", async () => {
    const { rerender } = render(page())
    add22()
    enter(field("skuOf 22 · Plata"), "UMB-PL-22")
    enter(field("stockOf 22 · Plata"), "3")
    // The page reads the new ones while the save is still on.
    save.mockImplementation(async () => {
      rerender(
        page({
          variants: [...variants, makeVariant(null, null, { id: "new" })],
        })
      )
      expect(cells("price")).toHaveLength(2)
      expect(screen.getByText("products.variantCount 4")).toBeTruthy()
    })
    expect(await pressSave()).toBeUndefined()
    expect(save).toHaveBeenCalledWith("prod_1", {
      options: [{ option_id: "t", add: ["22"] }],
      create: [
        {
          options: { Talle: "22", Metal: "Plata" },
          like: "20-Plata",
          sku: "UMB-PL-22",
          stock: 3,
        },
        { options: { Talle: "22", Metal: "Oro" }, like: "20-Oro", stock: 0 },
      ],
    })
    expect(bar.dirty).toBe(false)
    expect(cells("price")).toHaveLength(0)
    expect(screen.getByText("products.variantCount 5")).toBeTruthy()
  })

  it("saves nothing without a price, and shows the field even in a closed group", async () => {
    render(page())
    add22()
    fireEvent.change(cells("price")[0], { target: { value: "" } })
    fireEvent.click(button(/^22/))
    expect(cells("price")).toHaveLength(0)
    expect(await pressSave()).toBe(false)
    expect(save).not.toHaveBeenCalled()
    expect(cells("price")[0].getAttribute("aria-invalid")).toBe("true")
    expect(screen.getByText("priceMissing")).toBeTruthy()
    fireEvent.change(cells("price")[0], { target: { value: "100" } })
    expect(screen.queryByText("priceMissing")).toBeNull()
  })

  it("marks a code another product has, and keeps everything typed when a save fails", async () => {
    render(page())
    add22()
    enter(field("skuOf 22 · Oro"), "TAKEN")
    save.mockResolvedValueOnce({ takenSku: "TAKEN" })
    expect(await pressSave()).toBe(false)
    expect(field("skuOf 22 · Oro").getAttribute("aria-invalid")).toBe("true")
    expect(screen.getByText("skuTaken")).toBeTruthy()

    save.mockRejectedValueOnce(new Error("no"))
    await expect(bar.onSave(save as never)).rejects.toThrow("no")
    expect(cells("sku").map((input) => input.value)).toEqual(["", "TAKEN"])
  })

  it("discards everything", () => {
    render(page())
    add22()
    act(() => bar.onDiscard())
    expect(bar.dirty).toBe(false)
    expect(cells("price")).toHaveLength(0)
    expect(screen.queryByRole("textbox", { name: "addValue talle" })).toBeNull()
  })

  it("deletes a value with its variants once told what goes, when it is saved", async () => {
    render(page())
    expect(screen.queryByRole("button", { name: "eraseValue 18" })).toBeNull()
    fireEvent.click(button("editOptions"))
    prompt.mockResolvedValueOnce(false)
    await act(async () => void fireEvent.click(button("eraseValue 18")))
    expect(prompt).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "deleteValueTitle talle 18",
        description: "deleteValueUnits 2 units 10",
      })
    )
    expect(bar.dirty).toBe(false)
    await act(async () => void fireEvent.click(button("eraseValue 18")))
    expect(screen.queryByRole("button", { name: /^18/ })).toBeNull()
    // The last one would take every variant.
    expect(screen.queryByRole("button", { name: "eraseValue 20" })).toBeNull()
    await pressSave()
    expect(save).toHaveBeenCalledWith("prod_1", {
      options: [{ option_id: "t", remove: ["val_18"] }],
      remove_variants: ["18-Plata", "18-Oro"],
    })
  })

  it("renames a value by its name, everywhere", async () => {
    render(page())
    fireEvent.click(button("editOptions"))
    fireEvent.click(button("renameValue Plata"))
    enter(field("valueName Plata"), "Plata 925")
    // Its chip, and its row in each group.
    expect(screen.getAllByText("Plata 925")).toHaveLength(3)
    fireEvent.click(button("renameValue Oro"))
    press(field("valueName Oro"), "Escape")
    await pressSave()
    expect(save).toHaveBeenCalledWith("prod_1", {
      options: [
        { option_id: "m", rename: [{ id: "val_Plata", value: "Plata 925" }] },
      ],
    })
  })

  it("adds an option: the variants there take its first value", async () => {
    render(page())
    fireEvent.click(button("anotherOption"))
    expect(document.activeElement).toBe(field("optionName"))
    expect(await pressSave()).toBe(false)
    expect(screen.getByText("optionMissing")).toBeTruthy()
    fireEvent.change(field("optionName"), { target: { value: "Grabado" } })
    press(field("optionName"), "Enter")
    expect(document.activeElement).toBe(field("addValue grabado"))
    enter(field("addValue grabado"), "Sin grabado")
    expect(screen.getByText("currentTake 4 Sin grabado")).toBeTruthy()
    expect(cells("price")).toHaveLength(0)
    enter(field("addValue grabado"), "Con grabado")
    expect(cells("price")).toHaveLength(4)
    await pressSave()
    expect(save.mock.calls[0][1]).toMatchObject({
      new_options: [
        { title: "Grabado", values: ["Sin grabado", "Con grabado"] },
      ],
    })
  })

  it("starts options on a product in one version", () => {
    const one = {
      product: makeProduct({ options: [] }),
      variants: [makeVariant(null, null, { id: "one" })],
    }
    render(page(one))
    fireEvent.click(button("addOptions"))
    expect(document.activeElement).toBe(field("optionName"))
    enter(field("addValue value"), "S, M")
    expect(cells("price").map((input) => input.value)).toEqual(["1.290"])
    fireEvent.click(button("removeOption"))
    expect(button("addOptions")).toBeTruthy()
    expect(bar.dirty).toBe(false)
  })

  it("keeps prices, stock and options in the menu, and links to no form", () => {
    render(page())
    expect(screen.getByText("editPrices > prices")).toBeTruthy()
    expect(screen.getByText("inventory.stock.action > stock")).toBeTruthy()
    expect(screen.getByText("options > options/manage")).toBeTruthy()
    expect(screen.queryByText(/variants\/create/)).toBeNull()
    expect(screen.queryByRole("link", { name: "addVariants" })).toBeNull()
  })
})

describe("where the new variants' units go", () => {
  const place = (id: string, name: string, channel = "sc_web") => ({
    id,
    name,
    sales_channels: [{ id: channel }],
  })
  const PLACES = [
    place("sloc_store", "Depósito"),
    place("sloc_shop", "Local"),
    place("sloc_other", "Feria", "sc_other"),
  ]
  const kept = (...ids: string[]) =>
    variants.map((variant, i) => ({
      ...variant,
      inventory_items: ids.length
        ? [
            {
              inventory: {
                location_levels: [{ location_id: ids[i % ids.length] }],
              },
            },
          ]
        : [],
    }))
  const picker = () => screen.queryByRole("combobox", { name: "stockPlace" })
  const sent = async () => {
    add22()
    fireEvent.change(field(/^stockOfAll 22/), { target: { value: "4" } })
    await pressSave()
    return save.mock.calls[0][1] as { location_id?: string }
  }

  it("asks nothing in a store with one place", async () => {
    sells.stock_locations = [PLACES[0], PLACES[2]]
    render(page())
    expect(sells.asked).toBe(false)
    const change = await sent()
    expect(sells.asked).toBe(true)
    expect(change).not.toHaveProperty("location_id")
  })

  it("starts at the store's own among the places that sell", async () => {
    sells.stock_locations = PLACES
    render(page())
    expect(picker()).toBeNull()
    add22()
    expect(picker()!.textContent).toBe("Local")
    fireEvent.change(field(/^stockOfAll 22/), { target: { value: "4" } })
    await pressSave()
    expect(save.mock.calls[0][1]).toMatchObject({ location_id: "sloc_shop" })
  })

  it("starts where the other variants are, when that is one place", async () => {
    sells.stock_locations = PLACES
    render(page({ variants: kept("sloc_store") }))
    expect(await sent()).toMatchObject({ location_id: "sloc_store" })
  })

  it("starts at the store's own when they are in several", async () => {
    sells.stock_locations = PLACES
    render(page({ variants: kept("sloc_store", "sloc_shop") }))
    expect(await sent()).toMatchObject({ location_id: "sloc_shop" })
  })

  it("asks nothing for variants that don't count stock", () => {
    sells.stock_locations = PLACES
    render(
      page({ variants: variants.map((v) => ({ ...v, manage_inventory: false })) })
    )
    add22()
    expect(picker()).toBeNull()
  })
})
