// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest"

import es from "../../../i18n/translations/es.json"

/**
 * Pagly: the prices of a list on their own screen, with its real grid and its
 * real modal. The words of a price above the normal one take no key and no
 * click from either.
 */
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values: Record<string, unknown> = {}) => {
      const text = key
        .split(".")
        .reduce((at: any, part) => at?.[part], es as any)
      return typeof text === "string"
        ? text.replace(/{{(\w+)}}/g, (_, name) => String(values[name]))
        : key
    },
    i18n: { language: "es" },
  }),
  Trans: () => null,
  initReactI18next: { type: "3rdParty", init: () => {} },
}))
vi.mock("i18next", () => {
  const i18n = {
    resolvedLanguage: "es",
    language: "es",
    t: (key: string) => key,
  }
  return { default: { ...i18n, use: () => ({ ...i18n, use: () => i18n }) } }
})
vi.mock("../../../components/utilities/i18n", () => ({
  i18n: { t: (key: string) => key, on: () => {}, off: () => {} },
}))
vi.mock("../../../hooks/api/price-lists", () => ({
  useBatchPriceListPrices: () => ({ mutateAsync: vi.fn() }),
}))

import { RouteFocusModal } from "../../../components/modals"
import { PriceListPricesEditForm } from "../price-list-prices-edit/components/price-list-prices-edit-form"

const variant = (id: string, title: string) => ({
  id,
  title,
  product_id: "prod",
  prices: [{ amount: 6990, currency_code: "uyu", rules: {} }],
})
const products = [
  {
    id: "prod",
    title: "Zapatilla",
    variants: [variant("v7", "US 7"), variant("v8", "US 8")],
  },
] as any
const priceList = {
  id: "plist",
  title: "Mayoristas",
  type: "override",
  prices: ["v7", "v8"].map((variant_id, index) => ({
    id: variant_id,
    variant_id,
    currency_code: "uyu",
    amount: 8000 + index,
  })),
} as any

const box = { width: 1200, height: 700 }
const sizes: [string, PropertyDescriptor][] = [
  ["offsetWidth", { configurable: true, get: () => box.width }],
  ["offsetHeight", { configurable: true, get: () => box.height }],
]
const before = sizes.map(([name]) =>
  Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)
)
beforeAll(() => {
  sizes.forEach(([name, size]) =>
    Object.defineProperty(HTMLElement.prototype, name, size)
  )
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.scrollTo ??= () => {}
})
afterAll(() => {
  sizes.forEach(([name], at) =>
    Object.defineProperty(HTMLElement.prototype, name, before[at]!)
  )
})

let router: ReturnType<typeof createMemoryRouter>
beforeEach(async () => {
  router = createMemoryRouter(
    [
      { path: "/", element: <p>La lista</p> },
      {
        path: "/edit",
        element: (
          <RouteFocusModal>
            <PriceListPricesEditForm
              priceList={priceList}
              products={products}
              regions={
                [{ id: "reg_uy", name: "Uruguay", currency_code: "uyu" }] as any
              }
              currencies={[{ currency_code: "uyu" }] as any}
              pricePreferences={[]}
            />
          </RouteFocusModal>
        ),
      },
    ],
    { initialEntries: ["/edit"] }
  )
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  )
  await waitFor(() => expect(inputs()).toHaveLength(2))
})
afterEach(cleanup)

const inputs = () => [
  ...document.querySelectorAll<HTMLInputElement>("[role=grid] input"),
]
/** The cell a variant's price is in, with what lies over it. */
const cell = (at: number) =>
  inputs()[at].closest<HTMLElement>(".group\\/container")!
const overlay = (at: number) => cell(at).querySelector("[data-cell-overlay]")!
const selected = () =>
  screen
    .getByRole("status")
    .querySelector("p")
    ?.textContent?.replace(/\u00a0/g, " ")

const US7 = "US 7 · Es más alto que el precio normal ($ 6.990)"
const US8 = "US 8 · Es más alto que el precio normal ($ 6.990)"

it("the cell above one with a warning is still there to click", async () => {
  fireEvent.mouseDown(overlay(1))
  await waitFor(() => expect(selected()).toBe(US8))
  expect(screen.queryByRole("tooltip")).toBeNull()

  fireEvent.mouseDown(overlay(0))
  await waitFor(() => expect(selected()).toBe(US7))
})

it("Esc closes the screen from a cell with a warning", async () => {
  fireEvent.mouseDown(overlay(1))
  await waitFor(() => expect(selected()).toBe(US8))

  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
  })

  await waitFor(() => expect(router.state.location.pathname).toBe("/"))
})

it("a press on the icon selects its cell", async () => {
  fireEvent.mouseDown(cell(1).querySelector("[role=img]")!)

  await waitFor(() => expect(selected()).toBe(US8))
  expect(cell(1).contains(document.activeElement)).toBe(true)
})
