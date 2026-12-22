// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { queryClient } from "../../../lib/query-client"
import { ordersQueryKeys, useIsEmptyOrderEdit } from "../orders"

const listChanges = vi.hoisted(() => vi.fn())

vi.mock("../../../lib/client", () => ({
  sdk: { admin: { order: { listChanges } } },
}))

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

const edit = { id: "ordch_2", change_type: "edit" } as any
const answer = (actions: unknown[]) => ({
  order_changes: [
    { id: "ordch_1", actions: [] },
    { id: "ordch_2", actions },
  ],
})
const read = (change?: any) =>
  renderHook(() => useIsEmptyOrderEdit("order_1", change), { wrapper }).result

beforeEach(() => {
  listChanges.mockReset().mockResolvedValue(answer([]))
})

afterEach(() => {
  cleanup()
  queryClient.clear()
})

describe("useIsEmptyOrderEdit", () => {
  it("is true for an open edit with no changes, once it knows", async () => {
    const result = read(edit)

    expect(result.current).toBe(false)
    await waitFor(() => expect(result.current).toBe(true))
  })

  it("is false for an edit with changes, whatever the order's other edits had", async () => {
    listChanges.mockResolvedValue(answer([{ id: "ordchact_1" }]))
    const result = read(edit)

    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect(listChanges).toHaveBeenCalledTimes(1)
    expect(result.current).toBe(false)
  })

  it("asks again when the edit changes", async () => {
    const result = read(edit)
    await waitFor(() => expect(result.current).toBe(true))

    listChanges.mockResolvedValue(answer([{ id: "ordchact_1" }]))
    await act(() =>
      queryClient.invalidateQueries({
        queryKey: ordersQueryKeys.preview("order_1"),
      })
    )

    await waitFor(() => expect(result.current).toBe(false))
  })

  it.each([
    ["there is no open change", undefined],
    ["it is a return", { id: "ordch_2", change_type: "return_request" }],
  ])("asks nothing when %s", async (_, change) => {
    expect(read(change).current).toBe(false)
    expect(listChanges).not.toHaveBeenCalled()
  })
})
