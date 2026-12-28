// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  begin: vi.fn(),
  preview: { current: {} as any },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../../components/modals", () => ({
  RouteFocusModal: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("../../../../hooks/api/orders", () => ({
  useOrder: () => ({ order: { id: "order_1" } }),
  useOrderPreview: () => ({ order: mocks.preview.current }),
}))
vi.mock("../../../../hooks/api/order-edits", () => ({
  useCreateOrderEdit: () => ({ mutateAsync: mocks.begin }),
}))
vi.mock("../components/order-edit-create-form", () => ({
  OrderEditCreateForm: ({
    isApplying,
  }: {
    isApplying: { current: boolean }
  }) => (
    <button onClick={() => (isApplying.current = true)}>apply</button>
  ),
}))

import { OrderEditCreate } from "../order-edit-create"

const editing = {
  id: "order_1",
  order_change: { id: "ordch_1", change_type: "edit" },
}
const at = () => (
  <MemoryRouter initialEntries={["/orders/order_1/edits"]}>
    <Routes>
      <Route path="/orders/:id/edits" element={<OrderEditCreate />} />
    </Routes>
  </MemoryRouter>
)

beforeEach(() => mocks.begin.mockReset().mockResolvedValue({}))
afterEach(cleanup)

describe("the page an order is edited on", () => {
  it("starts an edit when the order has none", () => {
    mocks.preview.current = { id: "order_1" }
    render(at())

    expect(mocks.begin).toHaveBeenCalledTimes(1)
  })

  // The order is read again before the page is gone.
  it("doesn't start another one once its own is being applied", () => {
    mocks.preview.current = editing
    const { rerender } = render(at())
    fireEvent.click(screen.getByText("apply"))

    mocks.preview.current = { id: "order_1" }
    rerender(at())

    expect(mocks.begin).not.toHaveBeenCalled()
  })
})
