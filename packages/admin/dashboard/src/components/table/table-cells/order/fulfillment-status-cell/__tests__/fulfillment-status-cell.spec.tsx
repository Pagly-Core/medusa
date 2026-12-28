// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import { FulfillmentStatusCell } from "../fulfillment-status-cell"

it("a canceled order's cell says so, not that it is still to prepare", () => {
  const { container } = render(
    <FulfillmentStatusCell status="not_fulfilled" orderStatus="canceled" />
  )
  expect(container.textContent).toBe("orders.status.canceled")
})
