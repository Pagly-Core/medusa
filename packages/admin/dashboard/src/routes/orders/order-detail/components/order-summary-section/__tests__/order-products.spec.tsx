// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getLocaleAmount } from "../../../../../../lib/money-amount-helpers"
import { makeOrder, orderItem } from "../../../__fixtures__/order"
import { DEFAULT_FIELDS } from "../../../constants"
import { OrderSummarySection } from "../order-summary-section"

const fetch = vi.hoisted(() => vi.fn())
const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))

vi.mock("../../../../../../lib/client", () => ({
  sdk: { client: { fetch } },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "es" },
  }),
}))

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))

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

beforeEach(() => {
  zones.current = {}
  fetch.mockReset()
  fetch.mockResolvedValue({ labels: [] })
})

afterEach(() => {
  cleanup()
})

const renderProducts = (order = makeOrder()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TooltipProvider>
          <OrderSummarySection order={order} plugins={[]} />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

describe("OrderSummarySection as Productos", () => {
  it("is titled Productos", () => {
    renderProducts()
    expect(
      screen.getByRole("heading", { name: "orders.products.title" })
    ).toBeTruthy()
  })

  it("says each line's state on the line", () => {
    renderProducts()
    expect(screen.getAllByText("orders.lineState.toPrepare")).toHaveLength(2)
  })

  it("on a phone, gives the amounts a line under the name, and the stock's state one of its own", () => {
    const { container } = renderProducts(
      makeOrder({
        items: [
          orderItem("ring", {
            quantity: 1,
            unit_price: 14500,
            variant: { manage_inventory: true } as any,
          }),
        ],
      })
    )

    const state = screen.getByText("orders.reservations.notAllocatedLabel")
    const amounts = container.querySelector("[data-line-amounts]")

    // One column until there is room for two, and its own row in the amounts.
    expect(amounts?.parentElement?.className ?? "").toMatch(
      /(^| )grid-cols-1 .*sm:grid-cols-2/
    )
    expect(amounts?.contains(state)).toBe(true)
    expect(state.closest(".col-span-full.row-start-2")).toBeTruthy()
  })

  it("puts a pack's pieces under its name, with how many and what they come to", () => {
    const of = (position: number, unit: number) => ({
      pagly_pack_id: "prod_luna",
      pagly_bundle_key: "a",
      pagly_bundle_title: "Conjunto Luna",
      pagly_bundle_unit_quantity: unit,
      pagly_bundle_position: position,
      pagly_bundle_size: 2,
    })
    const { container } = renderProducts(
      makeOrder({
        items: [
          orderItem("ring", { quantity: 2, metadata: of(1, 1), is_tax_inclusive: true, original_total: 200, total: 160 }),
          orderItem("chain", { quantity: 4, metadata: of(2, 2), is_tax_inclusive: true, original_total: 100, total: 80 }),
        ],
      })
    )

    const pack = container.querySelector("[data-line-set]")!
    expect(pack.textContent).toContain("Conjunto Luna")
    expect(pack.textContent).toContain("products.pack.badge")
    expect(pack.textContent).toContain("2x")
    expect(pack.textContent).toContain(getLocaleAmount(240, "uyu"))
    expect(pack.querySelector("s")!.textContent).toBe(getLocaleAmount(300, "uyu"))
    expect(container.querySelectorAll("[data-set-piece]")).toHaveLength(2)
  })

  it("adds up a pack as its lines read: without tax when their prices leave it out", () => {
    const piece = (id: string, position: number) =>
      orderItem(id, {
        quantity: 1,
        metadata: {
          pagly_pack_id: "prod_luna",
          pagly_bundle_key: "a",
          pagly_bundle_title: "Conjunto Luna",
          pagly_bundle_unit_quantity: 1,
          pagly_bundle_position: position,
          pagly_bundle_size: 2,
        },
        is_tax_inclusive: false,
        subtotal: 100,
        original_total: 122,
        discount_total: 12.2,
        discount_tax_total: 2.2,
        total: 109.8,
      })
    const { container } = renderProducts(makeOrder({ items: [piece("ring", 1), piece("chain", 2)] }))

    const pack = container.querySelector("[data-line-set]")!
    expect(pack.querySelector("s")!.textContent).toBe(getLocaleAmount(200, "uyu"))
    expect(pack.textContent).toContain(getLocaleAmount(180, "uyu"))
  })

  it("adds up a pack without tax when the shipping's price leaves it out", () => {
    const piece = (id: string, position: number) =>
      orderItem(id, {
        quantity: 1,
        metadata: {
          pagly_pack_id: "prod_luna",
          pagly_bundle_key: "a",
          pagly_bundle_title: "Conjunto Luna",
          pagly_bundle_unit_quantity: 1,
          pagly_bundle_position: position,
          pagly_bundle_size: 2,
        },
        is_tax_inclusive: true,
        tax_lines: [{ code: "iva", rate: 22 }] as any,
        unit_price: 122,
        subtotal: 100,
        original_total: 122,
        discount_total: 12.2,
        discount_tax_total: 2.2,
        total: 109.8,
      })
    const { container } = renderProducts(
      makeOrder({
        items: [piece("ring", 1), piece("chain", 2)],
        shipping_methods: [{ id: "sm_1", is_tax_inclusive: false } as any],
      })
    )

    const pack = container.querySelector("[data-line-set]")!
    expect(pack.querySelector("s")!.textContent).toBe(getLocaleAmount(200, "uyu"))
    expect(pack.textContent).toContain(getLocaleAmount(180, "uyu"))
    expect(pack.textContent).not.toContain(getLocaleAmount(122, "uyu"))
  })

  it("puts each plugin line part under its line, with the order and the line", () => {
    const seen: [string, string][] = []
    const Part = ({ data, item }: any) => {
      seen.push([data.id, item.id])
      return <span data-testid={`part-${item.id}`} />
    }
    zones.current = { "order.details.line": [Part] }

    renderProducts()

    expect(screen.getByTestId("part-item_mug")).toBeTruthy()
    expect(screen.getByTestId("part-item_apron")).toBeTruthy()
    expect(seen).toContainEqual(["order_1", "item_apron"])
  })

  it("reads the money in order: subtotal, discount, shipping, total, tax included, paid", () => {
    const { container } = renderProducts()
    const text = container.textContent ?? ""
    const at = (key: string) => {
      const index = text.indexOf(key)
      expect(index, key).toBeGreaterThan(-1)
      return index
    }

    const order = [
      at("orders.summary.subtotal"),
      at("orders.summary.discount"),
      at("orders.summary.shipping"),
      at("orders.summary.total"),
      at("orders.summary.taxIncluded"),
      at("orders.summary.paid"),
    ]
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it("drops the totals that said the same thing twice", () => {
    renderProducts()
    expect(screen.queryByText("orders.summary.totalAfterDiscount")).toBeNull()
    expect(screen.queryByText("orders.summary.itemSubtotal")).toBeNull()
    expect(screen.queryByText("fields.total")).toBeNull()
  })

  it("says nothing is pending when nothing is", () => {
    renderProducts()
    expect(screen.queryByText("orders.summary.pending")).toBeNull()
  })

  it("puts tax before the total when prices don't include it", () => {
    const order = makeOrder()
    order.items = order.items.map((item: any) => ({
      ...item,
      is_tax_inclusive: false,
    }))
    const { container } = renderProducts(order)
    const text = container.textContent ?? ""

    expect(text.indexOf("orders.summary.tax")).toBeGreaterThan(-1)
    expect(text.indexOf("orders.summary.tax")).toBeLessThan(
      text.indexOf("orders.summary.total")
    )
    expect(screen.queryByText("orders.summary.taxIncluded")).toBeNull()
  })

  it("says what is still to capture when a payment is only authorized", () => {
    renderProducts(
      makeOrder({
        payment_collections: [
          { id: "paycol_1", status: "authorized", amount: 2833, captured_amount: 0, refunded_amount: 0, currency_code: "uyu", payments: [] },
        ],
      })
    )
    expect(screen.getByText("orders.summary.toCapture")).toBeTruthy()
  })

  it("doesn't call taxes included when shipping adds its own", () => {
    const order = makeOrder()
    order.shipping_methods = order.shipping_methods.map((sm: any) => ({ ...sm, is_tax_inclusive: false }))
    const { container } = renderProducts(order)
    const text = container.textContent ?? ""

    expect(screen.queryByText("orders.summary.taxIncluded")).toBeNull()
    expect(text.indexOf("orders.summary.tax")).toBeLessThan(text.indexOf("orders.summary.total"))
  })

  it("leaves out a taxes row when the order has none", () => {
    renderProducts(makeOrder({ tax_total: 0, original_tax_total: 0 }))
    expect(screen.queryByText("orders.summary.taxIncluded")).toBeNull()
    expect(screen.queryByText("orders.summary.tax")).toBeNull()
  })

  it("moves payment steps out to the next step", () => {
    renderProducts(
      makeOrder({
        summary: { pending_difference: 2833 },
        payment_collections: [
          { id: "paycol_1", status: "not_paid", amount: 2833, payments: [] },
        ],
      })
    )
    expect(
      screen.queryByRole("button", { name: "orders.payment.markAsPaid" })
    ).toBeNull()
  })

  // Pagly (F29-75): "$ 24.900,00 2x" next to the net "$ 40.819,67" read wrong.
  // With prices including IVA, a line's amount is its price times the
  // quantity, IVA included, as its unit price is.
  it("reads a line's amount with IVA when its price includes it", () => {
    const order = makeOrder()
    order.items = [
      orderItem("item_chair", {
        quantity: 2,
        unit_price: 24900,
        is_tax_inclusive: true,
        subtotal: 40819.67,
        original_total: 49800,
      }),
    ]
    const { container } = renderProducts(order)
    const text = container.textContent ?? ""

    expect(text).toContain(getLocaleAmount(49800, "uyu"))
    expect(text).not.toContain(getLocaleAmount(40819.67, "uyu"))
  })

  it("reads a line's amount without tax when its price leaves it out", () => {
    const order = makeOrder()
    order.items = [
      orderItem("item_chair", {
        quantity: 2,
        unit_price: 24900,
        is_tax_inclusive: false,
        subtotal: 49800,
        original_total: 60756,
      }),
    ]
    const { container } = renderProducts(order)
    const text = container.textContent ?? ""

    expect(text).toContain(getLocaleAmount(49800, "uyu"))
    expect(text).not.toContain(getLocaleAmount(60756, "uyu"))
  })

  // Pagly (F29-75 follow-up): Albura read "$ 49.800,00" on the line and
  // "$ 40.819,67" as the subtotal. With prices including IVA, subtotal and
  // shipping include it too, so the rows add up to the total in sight.
  const albura = (inclusive: boolean) => {
    const order = makeOrder()
    order.items = [
      orderItem("item_chair", {
        quantity: 2,
        unit_price: 24900,
        is_tax_inclusive: inclusive,
        subtotal: inclusive ? 40819.67 : 49800,
        original_total: inclusive ? 49800 : 60756,
      }),
    ]
    order.shipping_methods = order.shipping_methods.map((sm: any) => ({
      ...sm,
      is_tax_inclusive: inclusive,
      subtotal: inclusive ? 204.92 : 250,
      total: inclusive ? 250 : 305,
      original_total: inclusive ? 250 : 305,
    }))
    Object.assign(order, {
      item_subtotal: inclusive ? 40819.67 : 49800,
      original_item_total: inclusive ? 49800 : 60756,
      item_discount_total: 0,
      discount_total: 0,
      shipping_subtotal: inclusive ? 204.92 : 250,
      original_shipping_total: inclusive ? 250 : 305,
      shipping_total: inclusive ? 250 : 305,
      tax_total: inclusive ? 9025.41 : 11011,
      original_tax_total: inclusive ? 9025.41 : 11011,
      total: inclusive ? 50050 : 61061,
    })
    return order
  }

  const row = (label: string) =>
    screen.getByText(label).closest(".grid")?.textContent ?? ""

  it("reads subtotal and shipping with IVA when prices include it", () => {
    const { container } = renderProducts(albura(true))

    expect(row("orders.summary.subtotal")).toContain(getLocaleAmount(49800, "uyu"))
    expect(row("orders.summary.shipping")).toContain(getLocaleAmount(250, "uyu"))
    expect(container.textContent).not.toContain(getLocaleAmount(40819.67, "uyu"))
    expect(container.textContent).not.toContain(getLocaleAmount(204.92, "uyu"))
    // Subtotal + shipping is the total; IVA reads as included, after it.
    expect(container.textContent).toContain(getLocaleAmount(50050, "uyu"))
    expect(screen.getByText("orders.summary.taxIncluded")).toBeTruthy()
  })

  it("reads each shipping method with IVA when prices include it", () => {
    const { container } = renderProducts(albura(true))
    fireEvent.click(screen.getByText("orders.summary.shipping"))
    const text = container.textContent ?? ""
    const shipping = getLocaleAmount(250, "uyu")

    // The shipping row and its one method, both with IVA.
    expect(text.split(shipping).length - 1).toBe(2)
    expect(text).not.toContain(getLocaleAmount(204.92, "uyu"))
  })

  it("reads subtotal and shipping without tax when prices leave it out", () => {
    const { container } = renderProducts(albura(false))

    expect(row("orders.summary.subtotal")).toContain(getLocaleAmount(49800, "uyu"))
    expect(row("orders.summary.shipping")).toContain(getLocaleAmount(250, "uyu"))
    expect(container.textContent).not.toContain(getLocaleAmount(60756, "uyu"))
    expect(container.textContent).not.toContain(getLocaleAmount(305, "uyu"))
    expect(screen.getByText("orders.summary.tax")).toBeTruthy()
  })

  it("asks the order for its totals with IVA", () => {
    const fields = DEFAULT_FIELDS.split(",")
    expect(fields).toContain("original_item_total")
    expect(fields).toContain("original_shipping_total")
  })

  // Pagly (F29-75 review): with prices including IVA, the "Impuestos
  // incluidos" row is the IVA inside the total, after discounts. Albura with
  // 10% off the chairs: 49.800 − 4.980 + 250 = 45.070, whose IVA is
  // 45.070 × 22/122 = 8.127,38, not the 9.025,41 before the discount.
  const iva = (subtotal: number, total: number) => [
    { id: "tl_iva", code: "IVA", rate: 22, subtotal, total },
  ]

  const alburaDiscounted = (
    discount: { items: boolean; shipping: boolean }
  ) => {
    const order = albura(true)
    const itemDiscount = discount.items ? 4980 : 0
    const shippingDiscount = discount.shipping ? 250 : 0
    order.items = [
      orderItem("item_chair", {
        quantity: 2,
        unit_price: 24900,
        is_tax_inclusive: true,
        subtotal: 40819.67,
        original_total: 49800,
        total: 49800 - itemDiscount,
        adjustments: discount.items
          ? [{ id: "adj_10", code: "DIEZ", amount: 4980 }]
          : [],
        tax_lines: iva(8980.33, discount.items ? 8082.3 : 8980.33),
      }),
    ]
    order.shipping_methods = order.shipping_methods.map((sm: any) => ({
      ...sm,
      total: 250 - shippingDiscount,
      adjustments: discount.shipping
        ? [{ id: "adj_envio", code: "ENVIOGRATIS", amount: 250 }]
        : [],
      tax_lines: iva(45.08, discount.shipping ? 0 : 45.08),
    }))
    const total = 49800 - itemDiscount + 250 - shippingDiscount
    Object.assign(order, {
      item_discount_total: itemDiscount,
      shipping_discount_total: shippingDiscount,
      discount_total: itemDiscount + shippingDiscount,
      shipping_total: 250 - shippingDiscount,
      original_tax_total: 9025.41,
      tax_total: (discount.items ? 8082.3 : 8980.33) + (discount.shipping ? 0 : 45.08),
      total,
    })
    return order
  }

  const taxRow = (label: string) =>
    screen.getByText(label).closest(".justify-between")?.textContent ?? ""

  it("reads the IVA inside the total after an item discount", () => {
    renderProducts(alburaDiscounted({ items: true, shipping: false }))

    const included = taxRow("orders.summary.taxIncluded")
    expect(included).toContain(getLocaleAmount(8127.38, "uyu"))
    expect(included).not.toContain(getLocaleAmount(9025.41, "uyu"))

    // The breakdown by tax code adds up to the same IVA.
    fireEvent.click(screen.getByText("orders.summary.taxIncluded"))
    expect(taxRow("IVA")).toContain(getLocaleAmount(8127.38, "uyu"))
  })

  it("reads the IVA inside the total after a shipping discount", () => {
    renderProducts(alburaDiscounted({ items: false, shipping: true }))

    const included = taxRow("orders.summary.taxIncluded")
    expect(included).toContain(getLocaleAmount(8980.33, "uyu"))
    expect(included).not.toContain(getLocaleAmount(9025.41, "uyu"))

    fireEvent.click(screen.getByText("orders.summary.taxIncluded"))
    expect(taxRow("IVA")).toContain(getLocaleAmount(8980.33, "uyu"))
  })
})
