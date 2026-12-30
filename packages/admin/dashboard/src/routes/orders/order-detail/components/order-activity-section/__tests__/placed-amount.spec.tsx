// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const firstVersion = vi.hoisted(() => ({ current: undefined as any }))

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
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}))
vi.mock("../../../../../../hooks/api", () => ({
  useCancelOrderTransfer: () => ({ mutateAsync: vi.fn() }),
  useCustomer: () => ({}),
  // Only what was asked of the order comes back.
  useOrder: (_id: string, { fields }: { fields: string }) => {
    const names = fields.split(",").map((field) => field.split(".")[0])
    return {
      order:
        firstVersion.current &&
        Object.fromEntries(
          Object.entries(firstVersion.current).filter(([name]) =>
            names.includes(name)
          )
        ),
    }
  },
  useOrderChanges: () => ({ order_changes: [] }),
  useOrderLineItems: () => ({ order_items: [] }),
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useCancelClaim: () => ({ mutateAsync: vi.fn() }),
  useClaims: () => ({ claims: [] }),
}))
vi.mock("../../../../../../hooks/api/exchanges", () => ({
  useCancelExchange: () => ({ mutateAsync: vi.fn() }),
  useExchanges: () => ({ exchanges: [] }),
}))
vi.mock("../../../../../../hooks/api/returns", () => ({
  useCancelReturn: () => ({ mutateAsync: vi.fn() }),
  useReturns: () => ({ returns: [] }),
}))
vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({ getRelativeDate: () => "", getFullDate: () => "" }),
}))

import { OrderTimeline } from "../order-timeline"

afterEach(cleanup)

const version = (version: number, total: number, items: { id: string }[]) => ({
  id: "order_1",
  version,
  total,
  items,
  currency_code: "uyu",
  created_at: "2026-12-29T12:00:00.000Z",
  payment_collections: [],
  fulfillments: [],
})

const renderTimeline = (now: unknown) => {
  render(
    <TooltipProvider>
      <OrderTimeline order={now as any} />
    </TooltipProvider>
  )
  return screen
    .getByText("orders.activity.events.placed.title")
    .closest("div.grid")!.textContent!
}

describe("what an order was placed for", () => {
  it("is what its first version came to", () => {
    firstVersion.current = version(1, 1290, [{ id: "item_1" }])

    expect(
      renderTimeline(version(3, 3873, [{ id: "item_1" }, { id: "item_2" }]))
    ).toMatch(/1[.,]290/)
  })

  // A draft can be made empty and get its products in edits: "Order placed $ 0.00".
  it("isn't said when it began as an empty draft", () => {
    firstVersion.current = version(1, 0, [])

    expect(renderTimeline(version(2, 3873, [{ id: "item_1" }]))).not.toMatch(
      /\d[.,]\d/
    )
  })

  it("is nothing for an order that cost nothing", () => {
    firstVersion.current = version(1, 0, [{ id: "item_1" }])

    expect(renderTimeline(version(2, 0, [{ id: "item_1" }]))).toMatch(/0[.,]00/)
  })
})
