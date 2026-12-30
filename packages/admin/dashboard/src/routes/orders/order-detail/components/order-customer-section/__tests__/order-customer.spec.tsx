// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { makeOrder } from "../../../__fixtures__/order"
import { OrderCustomerSection } from "../order-customer-section"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))

vi.mock("../../../../../../hooks/api/orders", () => ({
  useOrders: () => ({ count: 2 }),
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

beforeEach(() => {
  zones.current = {}
})

afterEach(() => {
  cleanup()
})

const renderCustomer = (order = makeOrder()) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <OrderCustomerSection order={order} />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("OrderCustomerSection as Cliente", () => {
  it("opens with the customer's initial, name, order count and since when", () => {
    renderCustomer(
      makeOrder({
        customer: {
          id: "cus_1",
          first_name: "Ana",
          last_name: "Pérez",
          email: "ana.perez@gmail.com",
          created_at: new Date().toISOString(),
        },
      } as never)
    )
    const link = screen.getAllByRole("link").find((l) =>
      l.getAttribute("href")?.startsWith("/customers/")
    )
    expect(link).toBeTruthy()
    expect(
      screen.getByText(/orders\.list\.orderCount · orders\.customer\.since/)
    ).toBeTruthy()
  })

  it("shows where the order goes, with its edit pencil", () => {
    renderCustomer()
    expect(screen.getByText("orders.customer.shippingAddress")).toBeTruthy()
    expect(screen.getByText(/Av\. 18 de Julio/)).toBeTruthy()
    const edit = screen.getByRole("link", {
      name: "addresses.shippingAddress.editHeader",
    })
    expect(edit.getAttribute("href")).toMatch(/shipping-address$/)
  })

  it("has a pencil beside the email and the invoice, and no menu", () => {
    renderCustomer()
    const pencil = (name: string) =>
      screen.getByRole("link", { name }).getAttribute("href")
    expect(pencil("email.editHeader")).toMatch(/\/email$/)
    expect(pencil("addresses.billingAddress.editHeader")).toMatch(
      /\/billing-address$/
    )
    expect(document.querySelector("[aria-haspopup=menu]")).toBeNull()
  })

  it("keeps the section and its pencil when the order has no address, so one can be added", () => {
    renderCustomer(makeOrder({ shipping_address: null }))
    expect(screen.getByText("orders.customer.shippingAddress")).toBeTruthy()
    expect(screen.getByText("orders.customer.noShippingAddress")).toBeTruthy()
    const edit = screen.getByRole("link", {
      name: "addresses.shippingAddress.editHeader",
    })
    expect(edit.getAttribute("href")).toMatch(/shipping-address$/)
  })

  it("doesn't say the invoice goes like the shipping when there's no address at all", () => {
    renderCustomer(makeOrder({ shipping_address: null, billing_address: null }))
    expect(screen.queryByText("orders.customer.billingSameAsShipping")).toBeNull()
    expect(screen.getByText("orders.customer.noBillingAddress")).toBeTruthy()
  })

  it("says the invoice goes like the shipping when there is no billing address", () => {
    renderCustomer()
    expect(screen.getByText("orders.customer.billing")).toBeTruthy()
    expect(
      screen.getByText("orders.customer.billingSameAsShipping")
    ).toBeTruthy()
  })

  it("shows a billing address of its own", () => {
    renderCustomer(
      makeOrder({
        billing_address: {
          id: "addr_bill",
          first_name: "Estudio",
          last_name: "Lino SRL",
          address_1: "Colonia 1020",
          city: "Montevideo",
          postal_code: "11100",
          country_code: "uy",
        },
      })
    )
    expect(screen.getByText(/Colonia 1020/)).toBeTruthy()
  })

  it("says that an order has no customer, with nothing to copy", () => {
    renderCustomer(
      makeOrder({ customer: null, customer_id: null, email: null, shipping_address: null, billing_address: null } as never)
    )
    expect(screen.getByText("orders.customer.none")).toBeTruthy()
    expect(screen.queryByText("fields.id")).toBeNull()
    expect(screen.queryByText("orders.customer.contactLabel")).toBeNull()
    // One can still be told where it goes.
    expect(screen.getByRole("link", { name: "email.editHeader" })).toBeTruthy()
  })

  it("names who bought without an email, and links to no customer", () => {
    const order = makeOrder({ customer: null, customer_id: null, email: null } as never)
    renderCustomer({ ...order, shipping_address: { ...order.shipping_address, first_name: "Leo", last_name: "Paz" } } as never)
    expect(screen.getAllByText(/Leo Paz/).length).toBeGreaterThan(1)
    expect(screen.queryByText("fields.id")).toBeNull()
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href")?.startsWith("/customers/"))).toBe(false)
  })

  it("puts plugin customer parts inside the card, with the order", () => {
    const seen: string[] = []
    const Checkout = ({ data }: any) => {
      seen.push(data.id)
      return <div data-testid="checkout-answers" />
    }
    zones.current = { "order.details.customer": [Checkout] }

    renderCustomer()

    expect(screen.getByTestId("checkout-answers")).toBeTruthy()
    expect(seen[0]).toBe("order_1")
  })
})
