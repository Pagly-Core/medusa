// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { RouterProvider, createMemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
  // Radix's checkbox and popover measure themselves; jsdom has no observer.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  // The table goes back to its start on each page; jsdom can't scroll.
  Element.prototype.scroll ??= () => {}
  return { orders: [] as Record<string, unknown>[], isPlaceholderData: false }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values && "count" in values ? `${key} ${values.count}` : key,
    i18n: { language: "es" },
  }),
}))

vi.mock("../../../../../../hooks/table/filters", () => ({
  useOrderTableFilters: () => [],
}))

vi.mock("../../../../../../hooks/api/store", () => ({ useStore: () => ({}) }))

// Two pages of orders. The figures' own call (300 orders) has no answer.
vi.mock("../../../../../../hooks/api/orders", () => ({
  useOrders: ({ limit, offset }: { limit: number; offset?: number }) =>
    limit > 20
      ? { isPending: true }
      : {
          orders: mocks.orders.slice(offset ?? 0, (offset ?? 0) + limit),
          count: mocks.orders.length,
          isPlaceholderData: mocks.isPlaceholderData,
          isLoading: false,
          isError: false,
          error: null,
        },
}))

import {
  ORDER_LIST_HOOK_KEY,
  OrderListExtension,
} from "../../../../../../lib/order-list-extension"
import { OrderListTable } from "../order-list-table"

const register = (extension: Record<string, unknown>) => {
  ;(globalThis as Record<string, unknown>)[ORDER_LIST_HOOK_KEY] = (
    params: URLSearchParams
  ): OrderListExtension => ({
    query: { delivery: params.get("delivery") ?? undefined },
    ...extension,
  })
}

const open = (search = "") => {
  const router = createMemoryRouter(
    [
      { path: "/orders", element: <OrderListTable /> },
      { path: "/orders/:id", element: <p>an order</p> },
    ],
    { initialEntries: [`/orders${search}`] }
  )
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  )
  return router
}

const row = (number: number) =>
  screen.getByRole("checkbox", { name: `general.select #${number}` })
const isTicked = (number: number) =>
  row(number).getAttribute("aria-checked") === "true"
const bar = (count: number) =>
  screen.queryByText(`general.countSelected ${count}`)

beforeEach(() => {
  mocks.isPlaceholderData = false
  mocks.orders = Array.from({ length: 25 }, (_, i) => ({
    id: `order_${i + 1}`,
    display_id: i + 1,
    created_at: "2026-12-01T12:00:00.000Z",
    currency_code: "uyu",
    total: 100,
    payment_status: "captured",
    fulfillment_status: "not_fulfilled",
  }))
})

afterEach(() => {
  cleanup()
  delete (globalThis as Record<string, unknown>)[ORDER_LIST_HOOK_KEY]
})

describe("the order list's plugin commands", () => {
  const action = vi.fn()

  beforeEach(() => {
    action.mockReset()
    register({ commands: [{ key: "prepare", label: "Preparar", action }] })
  })

  it("has no checkboxes while no plugin adds a command", () => {
    register({ commands: [] })
    open()

    expect(screen.getByText("#1")).toBeTruthy()
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0)
  })

  it("runs a command on the ticked orders by id, then clears them", async () => {
    open()
    await userEvent.click(row(2))
    await userEvent.click(row(5))

    expect(bar(2)).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))

    expect(action).toHaveBeenCalledTimes(1)
    expect(action).toHaveBeenCalledWith(["order_2", "order_5"])
    await waitFor(() => expect(isTicked(2)).toBe(false))
  })

  // A scanner types its code as a keyboard does: a digit must run nothing.
  it("ticks with the keyboard, and gives a command no key it didn't ask for", async () => {
    open()
    act(() => row(3).focus())
    await userEvent.keyboard(" ")
    expect(isTicked(3)).toBe(true)

    await userEvent.keyboard("1")
    expect(action).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: "Preparar" }).querySelector("kbd")
    ).toBeNull()
  })

  it("runs once at a time, and unticks only the orders it was sent", async () => {
    let end = () => {}
    action.mockImplementation(() => new Promise<void>((done) => (end = done)))
    register({
      commands: [{ key: "prepare", label: "Preparar", action, shortcut: "p" }],
    })
    open()
    await userEvent.click(row(2))
    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))

    // One more is ticked while the first is being prepared.
    await userEvent.click(row(5))
    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
    await userEvent.keyboard("p")
    expect(action).toHaveBeenCalledTimes(1)
    expect(action).toHaveBeenCalledWith(["order_2"])

    await act(async () => end())
    expect(isTicked(2)).toBe(false)
    expect(isTicked(5)).toBe(true)

    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
    expect(action).toHaveBeenLastCalledWith(["order_5"])
    await act(async () => end())
  })

  it.each([
    ["at once", () => ({ keepSelection: true })],
    ["later", async () => ({ keepSelection: true })],
  ])("keeps the orders ticked when it answers so %s", async (_, answer) => {
    action.mockImplementation(answer)
    open()
    await userEvent.click(row(2))
    await userEvent.click(row(5))
    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
    await act(async () => {})
    expect(isTicked(2)).toBe(true)
    expect(bar(2)).toBeTruthy()

    // One fewer, and it runs again.
    action.mockImplementation(() => {})
    await userEvent.click(row(5))
    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
    expect(action.mock.calls).toEqual([[["order_2", "order_5"]], [["order_2"]]])
    await waitFor(() => expect(bar(1)).toBeNull())
  })

  it.each([
    [undefined],
    [null],
    [true],
    ["keepSelection"],
    [{}],
    [{ keepSelection: false }],
    [{ keepSelection: undefined }],
  ])("unticks them with any other answer (%j)", async (answer) => {
    action.mockResolvedValue(answer)
    open()
    await userEvent.click(row(2))
    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))

    await waitFor(() => expect(isTicked(2)).toBe(false))
    expect(bar(1)).toBeNull()
  })

  it.each([
    [
      "throws",
      () => {
        throw new Error("no printer")
      },
    ],
    ["rejects", () => Promise.reject(new Error("no printer"))],
  ])("keeps them, with no uncaught error, when it %s", async (_, fail) => {
    const uncaught = vi.fn()
    process.on("unhandledRejection", uncaught)
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      action.mockImplementation(fail)
      open()
      await userEvent.click(row(2))
      await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
      await act(() => new Promise<void>((done) => setTimeout(done, 20)))

      expect(uncaught).not.toHaveBeenCalled()
      expect(logged.mock.calls).toEqual([[new Error("no printer")]])
      expect(isTicked(2)).toBe(true)

      await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
      expect(action).toHaveBeenCalledTimes(2)
      await act(() => new Promise<void>((done) => setTimeout(done, 20)))
    } finally {
      process.off("unhandledRejection", uncaught)
      logged.mockRestore()
    }
  })

  it("ticks nothing on the last list's orders while a new one loads", async () => {
    const router = open()
    mocks.isPlaceholderData = true
    await act(() => router.navigate("/orders?q=ana"))
    await userEvent.click(row(1))
    expect(isTicked(1)).toBe(false)

    mocks.isPlaceholderData = false
    await act(() => router.navigate("/orders?q=ana&order=display_id"))
    await userEvent.click(row(1))
    expect(isTicked(1)).toBe(true)

    // Another page of the same list: what is shown is still in it.
    mocks.isPlaceholderData = true
    await act(() => router.navigate("/orders?q=ana&offset=20"))
    await userEvent.click(row(21))
    expect(bar(2)).toBeTruthy()
  })

  it("runs a command by the shortcut it names", async () => {
    const print = vi.fn()
    register({
      commands: [
        { key: "prepare", label: "Preparar", action },
        { key: "print", label: "Imprimir", action: print, shortcut: "i" },
      ],
    })
    open()
    await userEvent.click(row(4))
    await userEvent.keyboard("i")

    expect(print).toHaveBeenCalledWith(["order_4"])
    expect(action).not.toHaveBeenCalled()
  })

  it("never opens the order from a checkbox", async () => {
    const router = open()
    await userEvent.click(row(1))
    await userEvent.click(row(1).closest("td")!)

    expect(router.state.location.pathname).toBe("/orders")
  })

  it("ticks every order on the page", async () => {
    open()
    await userEvent.click(
      screen.getByRole("checkbox", { name: "general.selectAll" })
    )

    expect(bar(20)).toBeTruthy()
  })

  it("keeps the ticked orders from page to page, and in another order", async () => {
    const router = open()
    await userEvent.click(row(1))
    await act(() => router.navigate("/orders?offset=20"))

    expect(isTicked(21)).toBe(false)
    expect(bar(1)).toBeTruthy()
    await userEvent.click(row(21))

    await act(() => router.navigate("/orders?order=display_id"))
    expect(isTicked(1)).toBe(true)
    expect(bar(2)).toBeTruthy()

    await userEvent.click(screen.getByRole("button", { name: /Preparar/ }))
    expect(action).toHaveBeenCalledWith(["order_1", "order_21"])
  })

  it.each([
    ["a search", "q=ana"],
    ["a filter", "region_id=reg_1"],
    ["a plugin's filter", "delivery=today"],
    ["a tab", "tab=prepare"],
  ])("clears when %s changes what is listed, for good", async (_, search) => {
    const router = open()
    await userEvent.click(row(1))
    expect(bar(1)).toBeTruthy()

    await act(() => router.navigate(`/orders?${search}`))
    expect(isTicked(1)).toBe(false)
    expect(bar(1)).toBeNull()

    await act(() => router.navigate("/orders"))
    expect(isTicked(1)).toBe(false)
  })
})
