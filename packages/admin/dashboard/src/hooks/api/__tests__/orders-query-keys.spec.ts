import { QueryClient } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"

vi.mock("../../../lib/client", () => ({ sdk: {} }))
vi.mock("../../../lib/query-client", () => ({ queryClient: {} }))

import { ordersQueryKeys } from "../orders"

// The chat and the plugin's cards say that an order changed with ["orders"]:
// they don't know what the order's page read.
describe("what is read of an order", () => {
  it.each([
    ["its changes, the activity list's", ordersQueryKeys.changes("order_1")],
    ["its preview", ordersQueryKeys.preview("order_1")],
    ["its lines", ordersQueryKeys.lineItems("order_1", { limit: 1 })],
    ["its ways to ship", ordersQueryKeys.shippingOptions("order_1")],
  ])("is out of date once the orders are: %s", async (_, queryKey) => {
    const client = new QueryClient()
    client.setQueryData(queryKey, {})

    await client.invalidateQueries({ queryKey: ["orders"] })

    expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true)
  })
})
