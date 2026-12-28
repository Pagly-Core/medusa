// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

const confirm = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("../../../../../../hooks/api", () => ({
  useOrderPreview: () => ({
    order: {
      items: [],
      order_change: { change_type: "edit", status: "requested" },
    },
  }),
}))
vi.mock("../../../../../../hooks/api/order-edits", () => ({
  useCancelOrderEdit: () => ({ mutateAsync: vi.fn() }),
  useConfirmOrderEdit: () => ({ mutateAsync: confirm }),
}))

import es from "../../../../../../i18n/translations/es.json"
import { OrderActiveEditSection } from "../order-active-edit-section"

afterEach(cleanup)

// One gets here when the edit was asked for but couldn't be applied: nobody
// else is going to accept it.
describe("an edit asked for and not applied", () => {
  it("offers to apply it, by that name", () => {
    render(
      <OrderActiveEditSection order={{ id: "order_1", items: [] } as any} />,
      { wrapper: MemoryRouter }
    )

    fireEvent.click(
      screen.getByRole("button", { name: "orders.edits.panel.apply" })
    )
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it("never says that somebody has to answer", () => {
    expect(JSON.stringify(es.orders.edits.panel)).not.toMatch(/solicit/i)
  })
})
