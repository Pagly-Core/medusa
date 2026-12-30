// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../providers/feature-flag-provider", () => ({
  useFeatureFlag: () => false,
}))
vi.mock("../../../../components/layout-composer", () => {
  const LayoutComposer = () => null
  LayoutComposer.Entry = () => null
  return { LayoutComposer }
})
vi.mock("../components/order-list-table", () => ({
  OrderListTable: () => null,
  useOrderListTabs: () => undefined,
}))
vi.mock(
  "../components/order-list-table/configurable-order-list-table",
  () => ({ ConfigurableOrderListTable: () => null })
)
vi.mock("../components/order-list-table/order-stats", () => ({
  useOrderStats: () => undefined,
}))

import { OrderList } from "../order-list"

afterEach(cleanup)

describe("the order list's header", () => {
  it("offers to make an order, as the page's main button, beside the export", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/orders?q=ana"]}>
        <Routes>
          <Route path="/orders" element={<OrderList />} />
        </Routes>
      </MemoryRouter>
    )
    const header = within(
      container.querySelector<HTMLElement>("[data-page-header]")!
    )

    const [exported, create] = header.getAllByRole("link")
    expect(exported.getAttribute("href")).toBe("/orders/export?q=ana")
    expect(create.textContent).toBe("orders.createOrder")
    expect(create.getAttribute("href")).toBe("/draft-orders/create")
    expect(create.className).toContain("bg-ui-button-inverted")
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "orders.domain"
    )
  })
})
