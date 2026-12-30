// @vitest-environment jsdom
import { decorateCartTotals } from "@medusajs/framework/utils"
import { cleanup, render, screen, within } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  draftOrder,
  mugItem,
  shirtItem,
} from "../../../__tests__/fixtures/one-version-items"
import { inSpanish } from "../../../__tests__/fixtures/i18n"
import { SummarySection } from "../summary-section"

vi.mock("@medusajs/dashboard/components", () => ({ PluginParts: () => null }))
vi.mock("../../../hooks/api/draft-orders", () => ({
  useConvertDraftOrder: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

afterEach(cleanup)

type Sale = {
  taxesIn?: boolean
  /** Its shipping came with the draft, with the taxes apart. */
  shippingTaxesIn?: boolean
  currency?: string
  price?: number
  shirt?: number
  shirtTaxesIn?: boolean
  off?: number
  shippingOff?: number
}

/** A draft as the store works its totals out: three of one product, less a discount, sent for 390. */
const draftOf = ({
  taxesIn = true,
  shippingTaxesIn = taxesIn,
  currency = "uyu",
  price = 1290,
  shirt = 0,
  shirtTaxesIn = taxesIn,
  off = 387,
  shippingOff = 0,
}: Sale = {}) => {
  const line = (id: string, unit_price: number, quantity: number, off = 0) => ({
    id,
    unit_price,
    quantity,
    is_tax_inclusive: taxesIn,
    tax_lines: [{ code: "iva", rate: 22 }],
    adjustments: off
      ? [{ code: "PRIMERA10", amount: off, is_tax_inclusive: taxesIn }]
      : [],
  })
  const { items, ...totals } = JSON.parse(
    JSON.stringify(
      decorateCartTotals({
        currency_code: currency,
        items: [
          line(mugItem.id, price, 3, off),
          ...(shirt ? [
                {
                  ...line(shirtItem.id, shirt, 1),
                  is_tax_inclusive: shirtTaxesIn,
                },
              ] : []),
        ],
        shipping_methods: [
          {
            ...line("sm_1", 0, 1, shippingOff),
            amount: 390,
            is_tax_inclusive: shippingTaxesIn,
          },
        ],
      } as any)
    )
  )

  return draftOrder({
    ...totals,
    currency_code: currency,
    items: items.map((item: { id: string }) => ({
      ...[mugItem, shirtItem].find(({ id }) => id === item.id),
      ...item,
    })),
    promotions: off ? [{ id: "promo_1", code: "PRIMERA10" }] : [],
  })
}

const renderDraft = (order: any) =>
  render(
    <MemoryRouter>
      <SummarySection order={order} />
    </MemoryRouter>
  )

/** An amount as it is written in Spanish, in cents: "−$ 387,00" is -38700. */
const cents = (written: string) => {
  const [amount] = written.match(/[−-]?\s?[$₡]\s?[\d.]+,\d{2}/) ?? []
  const digits = Number((amount ?? "NaN").replace(/[^\d]/g, ""))
  return /[−-]/.test(amount ?? "") ? -digits : digits
}

const amountOf = (label: string) => {
  const row = screen.getByText(label).closest("div.grid, div.justify-between")!
  return cents(row.lastElementChild!.textContent!)
}
const amountIfAny = (label: string) =>
  screen.queryByText(label) ? amountOf(label) : 0

const lineOf = (title: string) =>
  screen.getByText(title).closest("div.grid")!.lastElementChild as HTMLElement

const addedUp = () =>
  amountOf("Subtotal") +
  amountOf("Envío") +
  amountIfAny("Descuento") +
  amountIfAny("Impuesto")

describe("a draft's amounts", () => {
  inSpanish()

  // 3.172,13 + 319,67 − 387 + 698,41 made 3.803,21, and the total is 3.873.
  it("have their taxes in when its prices do, as they will on the order's page", () => {
    renderDraft(draftOf())

    const mug = within(lineOf(mugItem.title)).getAllByText(/\$/)
    expect(mug.map(({ textContent }) => cents(textContent!))).toEqual([
      129000, 387000,
    ])
    expect(amountOf("Subtotal")).toBe(387000)
    expect(amountOf("Envío")).toBe(39000)
    expect(amountOf("Descuento")).toBe(-38700)
    expect(amountOf("Total")).toBe(387300)
    expect(amountOf("Impuestos incluidos")).toBe(69841)
    expect(screen.queryByText("Impuesto")).toBeNull()
    // Under the total: nobody adds them to it.
    expect(
      screen
        .getByText("Total")
        .compareDocumentPosition(screen.getByText("Impuestos incluidos")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it.each<[string, Sale]>([
    ["the taxes in the prices", {}],
    ["the taxes apart", { taxesIn: false }],
    ["the taxes of the shipping apart", { shippingTaxesIn: false }],
    ["no discount", { off: 0 }],
    ["no discount, taxes apart", { off: 0, taxesIn: false }],
    ["a fixed discount", { off: 333.33 }],
    ["a fixed discount, taxes apart", { off: 333.33, taxesIn: false }],
    ["two products", { shirt: 890.5 }],
    ["free shipping", { off: 0, shippingOff: 390 }],
    ["another currency", { currency: "usd", price: 12.99, off: 12.86 }],
    // 38,85 at 10% off: half a cent off, and half a cent left.
    ["half a cent on each side", { currency: "usd", price: 12.95, off: 3.885 }],
  ])("add up to its total with %s", (_, sale) => {
    const draft = draftOf(sale)
    renderDraft(draft)

    expect(addedUp()).toBe(amountOf("Total"))
    expect(Math.abs(amountOf("Total") - draft.total * 100)).toBeLessThan(0.51)
  })

  it.each<[string, Sale]>([
    ["in", { shirt: 890.5 }],
    ["apart", { shirt: 890.5, taxesIn: false }],
    ["in, but not the shipping's", { shirt: 890.5, shippingTaxesIn: false }],
    ["in for one product only", { shirt: 890.5, shirtTaxesIn: false }],
  ])("of its lines add up to its subtotal, taxes %s", (_, sale) => {
    renderDraft(draftOf(sale))

    const [mug, tee] = [mugItem.title, shirtItem.title].map((title) => ({
      unit: cents(lineOf(title).firstElementChild!.textContent!),
      total: cents(lineOf(title).lastElementChild!.textContent!),
    }))
    expect(mug.total + tee.total).toBe(amountOf("Subtotal"))
    // The price beside each makes it, but for the cent of each unit's rounding.
    expect(Math.abs(mug.unit * 3 - mug.total)).toBeLessThanOrEqual(1.5)
    expect(tee.unit).toBe(tee.total)
  })

  it("keep their taxes with a way to ship that costs nothing", () => {
    const draft = draftOf()
    renderDraft({
      ...draft,
      shipping_methods: [
        ...draft.shipping_methods,
        { id: "sm_2", amount: 0, is_tax_inclusive: false },
      ],
    })

    expect(amountOf("Subtotal")).toBe(387000)
    expect(addedUp()).toBe(amountOf("Total"))
  })

  // The dashboard's table gives it no decimals, and its amounts are written with two.
  it("keep the discount as it is in a currency written with more decimals than its own", () => {
    renderDraft(
      draftOf({ currency: "crc", price: 4115, off: 1234.5, taxesIn: false })
    )

    // 1.234,50 and its taxes.
    expect(amountOf("Descuento")).toBe(-150609)
  })

  it("never hide what is more than a rounding", () => {
    renderDraft({ ...draftOf(), total: 3000 })

    expect(amountOf("Descuento")).toBe(-38700)
  })
})
