// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>
  globals.__BACKEND_URL__ = "http://localhost:9000"
  globals.__AUTH_TYPE__ = "session"
  globals.__JWT_TOKEN_STORAGE_KEY__ = ""
  globals.__STOREFRONT_URL__ = ""
  globals.__BASE__ = "/"
})
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { count?: number }) =>
      values?.count ? `${key} ${values.count}` : key,
  }),
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useCancelClaim: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("../../../../../../hooks/api/exchanges", () => ({
  useCancelExchange: () => ({ mutateAsync: vi.fn() }),
}))

import { ClaimBody, ExchangeBody } from "../order-timeline"

afterEach(cleanup)

const made = {
  id: "one_1",
  order_id: "order_1",
  created_at: "2026-12-28",
  additional_items: [{ quantity: 1 }],
} as any
const back = { items: [{ quantity: 2 }] } as any

// Pagly: what goes out was named as what comes back, and the other way round.
describe("what a claim and an exchange move", () => {
  it("says a claim's new product is to send, and nothing to return without a return", () => {
    render(<ClaimBody claim={made} />)

    expect(
      screen.getByText("orders.activity.events.claim.itemsOutbound 1")
    ).toBeTruthy()
    expect(screen.queryByText(/itemsInbound/)).toBeNull()
  })

  it("says what comes back with a claim or an exchange is to return", () => {
    render(<ClaimBody claim={made} claimReturn={back} />)
    render(<ExchangeBody exchange={made} exchangeReturn={back} />)

    for (const kind of ["claim", "exchange"]) {
      expect(
        screen.getByText(`orders.activity.events.${kind}.itemsInbound 2`)
      ).toBeTruthy()
      expect(
        screen.getByText(`orders.activity.events.${kind}.itemsOutbound 1`)
      ).toBeTruthy()
    }
  })
})
