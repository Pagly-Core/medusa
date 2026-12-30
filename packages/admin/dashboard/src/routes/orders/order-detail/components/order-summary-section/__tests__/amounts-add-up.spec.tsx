// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { decorateCartTotals } from "@medusajs/utils"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import en from "../../../../../../i18n/translations/en.json"
import es from "../../../../../../i18n/translations/es.json"
import { OrderSummarySection } from "../order-summary-section"

const fetch = vi.hoisted(() => vi.fn())

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getWidgets: () => [] }),
}))
vi.mock("../../../../../../lib/client", () => ({ sdk: { client: { fetch } } }))
vi.mock("../../../../../../hooks/api/reservations", () => ({
  useReservationItems: () => ({ reservations: [] }),
}))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrder: () => ({ mutateAsync: vi.fn() }),
  useOrderPreview: () => ({ order: undefined }),
}))
vi.mock("../../../../../../hooks/api/returns", () => ({
  useReturns: () => ({ returns: [] }),
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useClaims: () => ({ claims: [] }),
}))
vi.mock("../../../../../../hooks/api/exchanges", () => ({
  useExchanges: () => ({ exchanges: [] }),
}))
vi.mock("../../../../../../hooks/api/payment-collections", () => ({
  useMarkPaymentCollectionAsPaid: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({ getRelativeDate: () => "", getFullDate: () => "" }),
}))

const credit = (reference: string, amount: number) => ({
  id: `cl_${reference}`,
  reference,
  reference_id: `${reference}_1`,
  amount,
  metadata: {},
  created_at: "2026-12-29T12:00:00.000Z",
})

type Sale = {
  taxesIn?: boolean
  /** Its shipping is priced with the taxes apart. */
  shippingTaxesIn?: boolean
  /** A mug beside the kits: whether its price has its taxes. */
  mugTaxesIn?: boolean
  /** Kits that came back. */
  returned?: number
  currency?: string
  price?: number
  off?: number
  shippingOff?: number
  credits?: ReturnType<typeof credit>[]
}

/** An order as the store works its totals out: three kits, less a discount, sent for 390. */
const orderOf = ({
  taxesIn = true,
  shippingTaxesIn = taxesIn,
  mugTaxesIn,
  returned = 0,
  currency = "uyu",
  price = 1290,
  off = 387,
  shippingOff = 0,
  credits = [],
}: Sale = {}) => {
  const tax_lines = () => [{ code: "iva", rate: 22 }]
  const adjustments = (amount: number) =>
    amount ? [{ code: "PRIMERA10", amount, is_tax_inclusive: taxesIn }] : []
  const priced = decorateCartTotals({
    currency_code: currency,
    items: [
      {
        id: "item_kit",
        unit_price: price,
        quantity: 3,
        is_tax_inclusive: taxesIn,
        tax_lines: tax_lines(),
        adjustments: adjustments(off),
        detail: { return_received_quantity: returned },
      },
      ...(mugTaxesIn === undefined
        ? []
        : [
            {
              id: "item_mug",
              unit_price: 890.5,
              quantity: 2,
              is_tax_inclusive: mugTaxesIn,
              tax_lines: tax_lines(),
              adjustments: [],
            },
          ]),
    ],
    shipping_methods: [
      {
        id: "sm_1",
        amount: 390,
        is_tax_inclusive: shippingTaxesIn,
        tax_lines: tax_lines(),
        adjustments: adjustments(shippingOff),
      },
    ],
    credit_lines: credits,
  } as any)
  const order = JSON.parse(JSON.stringify(priced))

  return {
    ...order,
    id: "order_1",
    status: "pending",
    display_id: 1,
    payment_collections: [],
    credit_lines: credits,
    summary: { pending_difference: 0 },
    items: order.items.map((item: object) => ({
      ...item,
      title: "Kit",
      thumbnail: null,
      detail: {},
      variant: { manage_inventory: false, options: [] },
    })),
    shipping_methods: order.shipping_methods.map((method: object) => ({
      ...method,
      name: "Envío a domicilio",
      created_at: "2026-12-29T12:00:00.000Z",
    })),
  }
}

const renderOrder = (order: any) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <TooltipProvider>
          <OrderSummarySection
            order={order}
            plugins={[{ name: "@medusajs/loyalty-plugin" }] as any}
          />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

/** An amount as it is written in Spanish, in cents: "−$ 1.290,50" is -129050. */
const cents = (written: string) => {
  const [amount] = written.match(/[−-]?\s?(?:US)?\$?\D*[\d.]+,\d{2}/) ?? []
  const digits = Number((amount ?? "NaN").replace(/[^\d]/g, ""))
  return /[−-]/.test(amount ?? "") ? -digits : digits
}

/** The rows of this name, without the detail that is under some of them. */
const rowsOf = (label: string) =>
  screen
    .queryAllByText(label)
    .filter((element) => !element.closest(".pl-5"))
    .map((element) => element.closest("div.grid, div.justify-between")!)
const amountOf = (label: string) => {
  const rows = rowsOf(label)
  expect({ label, rows: rows.length }).toEqual({ label, rows: 1 })
  return cents(rows[0].lastElementChild!.textContent!)
}
const amountIfAny = (label: string) =>
  rowsOf(label).length ? amountOf(label) : 0

const INCLUDED = "Impuestos incluidos"
const OF_THE_PURCHASE = "IVA de la compra"

/** The rows over the total, added up as they are written. */
const addedUp = () =>
  amountOf("Subtotal") +
  amountIfAny("Descuento") +
  amountOf("Envío") +
  amountIfAny("Impuestos") +
  amountIfAny("Tarjetas de regalo y saldo") +
  screen
    .queryAllByTestId("order-adjustment-row")
    .reduce((sum, row) => sum + cents(row.lastElementChild!.textContent!), 0)

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, es: { translation: es } },
    lng: "es",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  })
})

beforeEach(async () => {
  fetch.mockReset()
  fetch.mockResolvedValue({ discounts: [] })
  await i18n.changeLanguage("es")
})

afterEach(cleanup)

const giftCard = credit("gift-card", 1000.4)
const saldo = credit("store-credit", 840)
const refunded = credit("payment_collection", 676.23)

describe("an order's amounts", () => {
  it.each<[string, Sale]>([
    ["the taxes in the prices", {}],
    ["the taxes apart", { taxesIn: false }],
    ["no discount", { off: 0 }],
    ["a fixed discount", { off: 333.33 }],
    ["a fixed discount, taxes apart", { off: 333.33, taxesIn: false }],
    ["free shipping", { off: 0, shippingOff: 390 }],
    ["a gift card", { credits: [giftCard] }],
    ["store credit", { credits: [saldo] }],
    ["a part of it refunded", { credits: [refunded] }],
    [
      "a gift card, store credit and a refund, taxes apart",
      { taxesIn: false, credits: [giftCard, saldo, refunded] },
    ],
    ["another currency", { currency: "usd", price: 12.99, off: 12.86 }],
    ["the taxes of the shipping apart", { shippingTaxesIn: false }],
    ["the taxes of one product apart", { mugTaxesIn: false }],
  ])("add up to its total with %s", (_, sale) => {
    const order = orderOf(sale)
    renderOrder(order)

    expect(addedUp()).toBe(amountOf("Total"))
    expect(amountOf("Total")).toBe(Math.round(order.total * 100))
  })

  it.each<[string, Sale]>([
    ["in", { mugTaxesIn: true }],
    ["apart", { taxesIn: false, mugTaxesIn: false }],
    ["in, but not the shipping's", { shippingTaxesIn: false, mugTaxesIn: true }],
    ["in for one product only", { mugTaxesIn: false }],
  ])("of its lines add up to its subtotal, taxes %s", (_, sale) => {
    const { container } = renderOrder(orderOf(sale))

    const lines = Array.from(
      container.querySelectorAll("[data-line-amounts]"),
      (line) => ({
        unit: cents(line.firstElementChild!.textContent!),
        quantity: Number.parseInt(line.children[1].textContent!),
        total: cents(line.lastElementChild!.textContent!),
      })
    )
    expect(lines).toHaveLength(2)
    expect(lines[0].total + lines[1].total).toBe(amountOf("Subtotal"))
    // The price beside each makes it, but for the cent of each unit's rounding.
    for (const { unit, quantity, total } of lines) {
      expect(Math.abs(unit * quantity - total)).toBeLessThanOrEqual(quantity / 2)
    }
  })
})

describe("a line's price", () => {
  const unitOf = (container: HTMLElement) =>
    cents(
      container.querySelector("[data-line-amounts]")!.firstElementChild!
        .textContent!
    )

  // What the line comes to is then of the units that are left.
  it.each([1, 3])("is each unit's when %s of 3 came back", (returned) => {
    const { container } = renderOrder(
      orderOf({ shippingTaxesIn: false, off: 0, returned })
    )

    expect(unitOf(container)).toBe(105738)
  })

  it("keeps its taxes with a return sent for nothing, which says it has none", () => {
    const order = orderOf()
    const { container } = renderOrder({
      ...order,
      shipping_methods: [
        ...order.shipping_methods,
        { id: "sm_return", name: "Devolución", amount: 0, is_tax_inclusive: false },
      ],
    })

    expect(unitOf(container)).toBe(129000)
    expect(amountOf("Subtotal")).toBe(387000)
    expect(addedUp()).toBe(amountOf("Total"))
  })
})

// The amount is the store's: only what it is called depends on the order.
describe("the taxes under an order's total", () => {
  it("are in the total when nothing else changed it", () => {
    const order = orderOf()
    renderOrder(order)

    expect(amountOf(INCLUDED)).toBe(Math.round(order.tax_total * 100))
    expect(screen.queryByText(OF_THE_PURCHASE)).toBeNull()
  })

  it.each([
    ["a gift card paid a part", [giftCard]],
    ["store credit paid it whole", [credit("store-credit", 3873)]],
    ["a part was refunded without a return", [refunded]],
  ])("are the purchase's when %s", (_, credits) => {
    const order = orderOf({ credits })
    renderOrder(order)

    expect(amountOf(OF_THE_PURCHASE)).toBe(69841)
    expect(amountOf(OF_THE_PURCHASE)).toBe(Math.round(order.tax_total * 100))
    expect(screen.queryByText(INCLUDED)).toBeNull()
  })

  it("are in the total again when what changed it was taken back", () => {
    renderOrder(
      orderOf({
        credits: [
          credit("payment_collection", 500),
          credit("pagly_return_taken_off", -500),
        ],
      })
    )

    expect(amountOf(INCLUDED)).toBe(69841)
  })

  it("keep their name when they are added before the total", () => {
    renderOrder(orderOf({ taxesIn: false, credits: [giftCard] }))

    expect(amountOf("Impuestos")).toBe(93720)
    expect(screen.queryByText(OF_THE_PURCHASE)).toBeNull()
  })

  it("say it in English too", async () => {
    await i18n.changeLanguage("en")
    renderOrder(orderOf({ credits: [giftCard] }))

    expect(screen.getByText("Tax on the purchase")).toBeTruthy()
    expect(screen.queryByText("Taxes included")).toBeNull()
  })
})

describe("what gift cards and store credit paid", () => {
  it.each([
    ["en", "Gift cards and store credit"],
    ["es", "Tarjetas de regalo y saldo"],
  ])("has one name on the whole page, in %s", async (language, name) => {
    await i18n.changeLanguage(language)
    renderOrder(orderOf({ credits: [giftCard, saldo] }))

    const labels = screen.getAllByText(new RegExp(name, "i"))
    expect(labels).toHaveLength(2)
    expect(document.body.textContent).not.toMatch(/credit lines?/i)
  })

  it("has it without the plugin that adds them, too", async () => {
    await i18n.changeLanguage("en")
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TooltipProvider>
            <OrderSummarySection
              order={orderOf({ credits: [saldo] }) as any}
              plugins={[]}
            />
          </TooltipProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )

    expect(document.body.textContent).not.toMatch(/credit lines?/i)
  })
})
