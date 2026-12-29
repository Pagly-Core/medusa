// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { act, cleanup, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { useForm, type UseFormReturn } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import es from "../../../i18n/translations/es.json"

/**
 * Pagly: a list that replaces prices may charge some customers more than the
 * product's normal price. The merchant is told, beside the price and before
 * saving, and nothing stops them.
 */
const page = vi.hoisted(() => ({
  asked: [] as any[],
  products: [] as any[],
  cell: {} as any,
  isAnchor: false,
  type: "override",
  form: null as any,
}))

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
  const i18n = { resolvedLanguage: "es", language: "es", t: (key: string) => key }
  return { default: { ...i18n, use: () => ({ ...i18n, use: () => i18n }) } }
})
vi.mock("../../../components/utilities/i18n", () => ({
  i18n: { t: (key: string) => key },
}))
vi.mock("../../../hooks/api/products", () => ({
  useProducts: (query: any) => {
    page.asked.push(query)
    return { products: page.products, isLoading: false }
  },
}))
vi.mock("../../../hooks/api/price-lists", () => ({
  useBatchPriceListPrices: () => ({ mutateAsync: vi.fn() }),
  // As the store answers: only what is asked for.
  usePriceList: (_: string, { fields }: { fields: string }) => {
    const { type, ...rest } = list(page.type)
    return {
      price_list: fields.split(",").includes("type") ? { ...rest, type } : rest,
      isLoading: false,
    }
  },
}))
vi.mock("../common/hooks/use-price-list-currency-data", () => ({
  usePriceListCurrencyData: () => ({
    isReady: true,
    regions,
    currencies: [{ currency_code: "uyu" }],
    pricePreferences: [],
  }),
}))
vi.mock("react-router-dom", () => ({
  useParams: () => ({ id: "plist" }),
  useSearchParams: () => [new URLSearchParams()],
}))
vi.mock("../../../components/utilities/keybound-form", () => ({
  KeyboundForm: ({ children, onSubmit }: any) => (
    <form onSubmit={onSubmit}>{children}</form>
  ),
}))
vi.mock("../../../components/modals", () => {
  const Part = ({ children }: { children?: ReactNode }) => <>{children}</>
  const Modal = Object.assign(Part, {
    Form: Part,
    Title: Part,
    Description: Part,
    Header: Part,
    Body: Part,
    Footer: Part,
    Close: Part,
    Content: Part,
  })
  return {
    RouteFocusModal: Modal,
    StackedFocusModal: Modal,
    useRouteModal: () => ({ setCloseOnEscape: () => {}, handleSuccess: () => {} }),
    useStackedModal: () => ({ getIsOpen: () => false, setIsOpen: () => {} }),
  }
})
vi.mock("../../../components/data-grid", async (load) => ({
  ...(await load<object>()),
  DataGrid: (props: any) => <PriceCell form={props.state} />,
}))
vi.mock("../../../components/data-grid/hooks", () => ({
  useDataGridCell: () => page.cell,
  useDataGridCellError: () => ({ errors: {}, rowErrors: [] }),
}))

vi.mock("../price-list-prices-add/components/price-list-prices-add-form", () => ({
  PriceListPricesAddForm: (props: any) => {
    page.form = props
    return null
  },
}))

import { DataGridQuantityPriceCell } from "../../../components/data-grid/components/data-grid-quantity-price-cell"
import { QuantityPriceForm } from "../common/components/quantity-price-form/quantity-price-form"
import { PriceListPricesForm } from "../price-list-create/components/price-list-create-form/price-list-prices-form"
import { PriceListPricesAddPricesForm } from "../price-list-prices-add/components/price-list-prices-add-form/price-list-prices-add-prices-form"
import { PriceListProductsAdd } from "../price-list-prices-add/price-list-prices-add"
import { PriceListPricesEdit } from "../price-list-prices-edit/price-list-prices-edit"

const regions = [{ id: "reg_uy", name: "Uruguay", currency_code: "uyu" }] as any
const FIELD = "products.prod.variants.var.currency_prices.uyu.0.amount"
const TIERS = "products.prod.variants.var.conditional_currency_prices.uyu"

const list = (type: string) =>
  ({
    id: "plist",
    title: "Mayoristas",
    type,
    prices: [
      { id: "price", variant_id: "var", currency_code: "uyu", amount: 3000 },
    ],
  }) as any

const PriceCell = ({ form }: { form: UseFormReturn<any> }) => {
  page.cell = {
    field: FIELD,
    control: form.control,
    renderProps: {
      container: { isAnchor: page.isAnchor, field: FIELD, innerProps: {} },
      input: {},
    },
  }
  return (
    <DataGridQuantityPriceCell
      code="uyu"
      context={{} as any}
      getTieredFieldName={() => TIERS}
    />
  )
}

const shared = {
  regions,
  currencies: [{ currency_code: "uyu" }] as any,
  pricePreferences: [],
}

/** The price step of a form, with 3.000 for a variant whose normal price is 2.400. */
let form: UseFormReturn<any>
const Step = ({ type, screen: name }: { type: string; screen: string }) => {
  form = useForm<any>({
    defaultValues: {
      type,
      product_ids: [{ id: "prod" }],
      products: {
        prod: {
          variants: {
            var: { currency_prices: { uyu: [{ amount: 3000 }] }, region_prices: {} },
          },
        },
      },
    },
  })
  return name === "create" ? (
    <PriceListPricesForm form={form as any} {...shared} />
  ) : (
    <PriceListPricesAddPricesForm
      form={form as any}
      priceList={list(type)}
      {...shared}
    />
  )
}

const show = (ui: JSX.Element) => render(<TooltipProvider>{ui}</TooltipProvider>)

const WORDS = "Es más alto que el precio normal ($ 2.400)"
const plain = (text?: string | null) => text?.replace(/\u00a0/g, " ")
const note = () => plain(screen.queryByRole("img")?.getAttribute("aria-label"))
const total = () => plain(screen.queryByRole("status")?.textContent)

beforeEach(() => {
  page.asked = []
  page.isAnchor = false
  page.type = "override"
  page.products = [
    {
      id: "prod",
      title: "Mesa",
      variants: [
        {
          id: "var",
          title: "Roble",
          product_id: "prod",
          prices: [{ amount: 2400, currency_code: "uyu", rules: {} }],
        },
      ],
    },
  ]
})
afterEach(cleanup)

describe.each([
  ["a new list", (type: string) => <Step screen="create" type={type} />],
  ["products added to a list", (type: string) => <Step screen="add" type={type} />],
])("the prices of %s", (_, step) => {
  it("say which is higher than the normal one, and how many there are", () => {
    show(step("override"))

    expect(note()).toBe(WORDS)
    expect(total()).toBe("Precios más altos que el normal: 1")
  })

  it("say nothing once it no longer is", () => {
    show(step("override"))
    expect(note()).toBe(WORDS)

    act(() => form.setValue(FIELD, 2000))

    expect(note()).toBeUndefined()
    expect(total()).toBeFalsy()
  })

  it("say that a sale doesn't lower it", () => {
    show(step("sale"))

    expect(note()).toBe("No baja el precio normal ($ 2.400)")
    expect(total()).toBe("Precios que no bajan el normal: 1")
  })

  it("bring the normal ones in the products' own request", () => {
    show(step("override"))

    expect(page.asked[0].fields).toContain("variants.prices.amount")
    expect(page.asked[0].fields).toContain("variants.prices.price_rules.value")
  })
})

it("the prices a list has already say so when they are opened", () => {
  show(<PriceListPricesEdit />)

  expect(page.asked[0].fields).toContain("variants.prices.amount")
  expect(note()).toBe(WORDS)
  expect(total()).toBe("Precios más altos que el normal: 1")
})

it("a sale's say that they don't lower it", () => {
  page.type = "sale"
  show(<PriceListPricesEdit />)

  expect(note()).toBe("No baja el precio normal ($ 2.400)")
  expect(total()).toBe("Precios que no bajan el normal: 1")
})

it("adding products asks for the list's type too", () => {
  page.type = "sale"
  show(<PriceListProductsAdd />)

  expect(page.form.priceList.type).toBe("sale")
})

it("the cell the merchant is on says it in words, with no pointer over it", () => {
  page.isAnchor = true
  show(<Step screen="create" type="override" />)

  expect(plain(screen.queryByRole("tooltip")?.textContent)).toBe(WORDS)
  const described = document.querySelector("input")?.getAttribute("aria-describedby")
  expect(plain(document.getElementById(described!)?.getAttribute("aria-label"))).toBe(WORDS)
})

it("a cell whose price by quantity is higher says so", () => {
  show(<Step screen="create" type="override" />)

  act(() => {
    form.setValue(FIELD, "")
    form.setValue(TIERS, [{ amount: 2500, min_quantity: 10 }])
  })

  expect(note()).toBe("Un precio condicional es más alto que el normal")
  expect(total()).toBe("Precios más altos que el normal: 1")
})

it("a price by quantity says it under its amount", () => {
  show(
    <QuantityPriceForm
      info={{
        currency: { code: "uyu", symbol_native: "$", decimal_digits: 2 } as any,
        name: "Mesa",
        prices: [{ amount: 2500, min_quantity: 10 }],
      }}
      noteOf={(amount, quantity) => `${amount} desde ${quantity}`}
      onClose={() => {}}
      onSave={() => {}}
    />
  )

  expect(screen.queryByText("2500 desde 10")).not.toBeNull()
})
