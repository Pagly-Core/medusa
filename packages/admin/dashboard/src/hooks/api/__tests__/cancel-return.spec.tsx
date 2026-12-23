// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { ReactNode } from "react"
import { expect, it, vi } from "vitest"

import { queryClient } from "../../../lib/query-client"
import { claimsQueryKeys } from "../claims"
import { useCancelReturn } from "../returns"

vi.mock("../../../lib/client", () => ({
  sdk: { admin: { return: { cancel: async () => ({ return: {} }) } } },
}))

vi.mock("../../../lib/query-client", async () => {
  const { QueryClient } = await import("@tanstack/react-query")
  return { queryClient: new QueryClient() }
})

it("reads the order's claims again: what one asked back stays with the customer", async () => {
  const CLAIMS = claimsQueryKeys.list({ order_id: "order_1" })
  queryClient.setQueryData(CLAIMS, {})
  const { result } = renderHook(() => useCancelReturn("ret_1", "order_1"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })

  await act(async () => {
    await result.current.mutateAsync()
  })

  expect(queryClient.getQueryState(CLAIMS)?.isInvalidated).toBe(true)
})
