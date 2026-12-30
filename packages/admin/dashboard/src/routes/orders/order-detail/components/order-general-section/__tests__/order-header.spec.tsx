// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { makeOrder } from "../../../__fixtures__/order"
import { OrderGeneralSection } from "../order-general-section"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "es", dir: () => "ltr" },
  }),
}))

vi.mock("../../../../../../lib/client", () => ({ sdk: {} }))
vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({ getWidgets: () => [] }),
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useClaims: () => ({ claims: [] }),
}))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrder: () => ({ mutateAsync: vi.fn() }),
  useOrderPreview: () => ({ order: undefined }),
  useOrders: (query: { order?: string }) => ({
    orders: [
      { id: query.order === "created_at" ? "order_next" : "order_prev" },
    ],
  }),
}))

vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({ getFullDate: () => "20 nov 2026, 10:19" }),
}))

afterEach(() => {
  cleanup()
})

/** The facts under the title, one per piece, in order (the dots between them are empty). */
const facts = (container: HTMLElement) =>
  Array.from(
    container.querySelector("[data-page-header-facts]")?.children ?? []
  )
    .map((el) => el.textContent)
    .filter(Boolean)

const renderHeader = (order = makeOrder()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TooltipProvider>
          <OrderGeneralSection order={order} />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

describe("OrderGeneralSection as the header", () => {
  it("says when, where and who in one line", () => {
    const { container } = renderHeader()
    expect(facts(container)).toEqual([
      "20 nov 2026, 10:19",
      "Tienda online",
      "Ana Pérez",
    ])
  })

  it("is the page header: the order's number is the page's only h1, with the menu by the arrows", () => {
    const { container } = renderHeader()
    expect(container.querySelector("[data-page-header]")).toBeTruthy()
    expect(container.querySelectorAll("h1")).toHaveLength(1)
    const actions = container.querySelector("[data-page-header-actions]")!
    expect(
      actions.contains(screen.getByRole("link", { name: "orders.page.next" }))
    ).toBe(true)
    expect(actions.querySelectorAll("button").length).toBeGreaterThan(0)
  })

  it("has the arrows by the number on a phone, once, and after the buttons from there up", () => {
    const { container } = renderHeader()
    const corner = container.querySelector("[data-page-header-corner]")!
    expect(
      corner.contains(screen.getByRole("link", { name: "orders.page.next" }))
    ).toBe(true)
    expect(corner.className).toMatch(/\babsolute\b.*\bsm:static\b/)
    const actions = container.querySelector("[data-page-header-actions]")!
    expect(actions.lastElementChild).toBe(corner)
  })

  it("says nothing of preparing an order once it is canceled", () => {
    const { container } = renderHeader(
      makeOrder({ status: "canceled", fulfillment_status: "not_fulfilled" })
    )
    expect(container.textContent).toContain("orders.status.canceled")
    expect(container.textContent).not.toContain("orders.fulfillment.status")
  })

  it("links to the orders placed before and after this one", () => {
    renderHeader()
    expect(
      screen
        .getByRole("link", { name: "orders.page.previous" })
        .getAttribute("href")
    ).toBe("/orders/order_prev")
    expect(
      screen
        .getByRole("link", { name: "orders.page.next" })
        .getAttribute("href")
    ).toBe("/orders/order_next")
  })

  // Pagly: each store numbers its own orders from 1001 (custom_display_id); Medusa's display_id is
  // shared by every store.
  it("heads the order with the store's own number, and copies that one", () => {
    renderHeader(
      makeOrder({ display_id: 4562, custom_display_id: "1001" } as never)
    )

    expect(
      screen.getByRole("heading", {
        name: 'orders.page.title {"number":"#1001"}',
      })
    ).toBeTruthy()
    expect(screen.queryByText("#4562")).toBeNull()
  })

  it("says nothing of preparing one whose money all went back before it was", () => {
    const collections = (refunded_amount: number) => [{ captured_amount: 1000, refunded_amount }] as never
    renderHeader(makeOrder({ status: "pending", fulfillment_status: "not_fulfilled", payment_collections: collections(400) }))
    expect(screen.getByText("orders.fulfillment.status.notFulfilled")).toBeTruthy()
    cleanup()
    renderHeader(makeOrder({ status: "pending", fulfillment_status: "not_fulfilled", payment_collections: collections(1000) }))
    expect(screen.queryByText("orders.fulfillment.status.notFulfilled")).toBeNull()
  })

  it("lets the badges wrap below the number on a narrow screen", () => {
    renderHeader()
    const title = screen.getByRole("heading", { level: 1 })
    expect(title.parentElement?.className).toContain("flex-wrap")
  })

  it("leaves the customer out when the order has none", () => {
    const { container } = renderHeader(
      makeOrder({ customer: null, email: null })
    )
    expect(facts(container)).toEqual(["20 nov 2026, 10:19", "Tienda online"])
  })
})
