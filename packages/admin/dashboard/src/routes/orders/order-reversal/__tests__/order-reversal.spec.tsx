// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { FetchError } from "@medusajs/js-sdk"
import { QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ComponentType, useState } from "react"
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
} from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  Object.assign(globalThis, {
    __BASE__: "/",
    __BACKEND_URL__: "/",
    __STOREFRONT_URL__: "/",
    __AUTH_TYPE__: "session",
    __JWT_TOKEN_STORAGE_KEY__: undefined,
  })
  return {
    zones: {} as Record<string, unknown[]>,
    retrieve: vi.fn(),
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../lib/client", () => ({
  sdk: {
    admin: { order: { retrieve: mocks.retrieve } },
    client: {
      fetch: (path: string, { query }: { query: unknown }) =>
        mocks.retrieve(path.split("/").pop(), query),
    },
  },
}))

vi.mock("../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => mocks.zones[zone] ?? [],
  }),
}))

import { exchangesQueryKeys } from "../../../../hooks/api/exchanges"
import { ordersQueryKeys, useOrder } from "../../../../hooks/api/orders"
import { returnsQueryKeys } from "../../../../hooks/api/returns"
import { queryClient } from "../../../../lib/query-client"
import type { OrderReversalPartProps } from "../../../../lib/order-parts"
import { OrderReversal } from "../order-reversal"

/**
 * Pagly: a plugin part in `order.reversal` fills this modal. Without one, the
 * address gives core's own return form.
 */
const fill = (
  Part: ComponentType<OrderReversalPartProps>,
  ...more: ComponentType[]
) => {
  mocks.zones = { "order.reversal": [Part, ...more] }
}

const OrderPage = () => {
  useOrder("order_1", { fields: "id" })
  return (
    <div>
      <p>order page</p>
      <Outlet />
    </div>
  )
}

const show = (search = "") => {
  const router = createMemoryRouter(
    [
      {
        path: "/orders/:id",
        element: <OrderPage />,
        errorElement: <p>order page is down</p>,
        children: [
          { path: "reversal", element: <OrderReversal /> },
          { path: "returns", element: <p>core return form</p> },
        ],
      },
      { path: "/list", element: <p>list</p> },
    ],
    { initialEntries: [`/orders/order_1/reversal${search}`] }
  )
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  )
  return router
}

const PROMPT = "general.unsavedChangesTitle"
const at = (router: ReturnType<typeof show>) => router.state.location.pathname

/** Something read before and not on screen, as the order page leaves it. */
const keep = async (queryKey: readonly unknown[]) => {
  await queryClient.prefetchQuery({ queryKey, queryFn: async () => ({}) })
  return () => queryClient.getQueryState(queryKey)!.isInvalidated
}

beforeEach(() => {
  mocks.zones = {}
  mocks.retrieve.mockImplementation(async (id: string) => ({ order: { id } }))
  const { queries } = queryClient.getDefaultOptions()
  queryClient.setDefaultOptions({ queries: { ...queries, retry: false } })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  queryClient.clear()
  vi.restoreAllMocks()
  mocks.retrieve.mockReset()
})

describe("/orders/:id/reversal", () => {
  it("goes to core's return form while no plugin fills it", async () => {
    const router = show()

    expect(await screen.findByText("core return form")).toBeTruthy()
    expect(at(router)).toBe("/orders/order_1/returns")
  })

  it("draws the first part, with the order and what the address asks for", async () => {
    const seen = vi.fn()
    fill(
      (props) => {
        seen(props)
        return <p>part</p>
      },
      () => <p>second</p>
    )
    show("?request=orq_1&reversal=orv_1")

    expect((await screen.findByText("part")).closest("[role=dialog]")).toBeTruthy()
    expect(screen.queryByText("second")).toBeNull()
    expect(seen.mock.lastCall![0]).toMatchObject({
      order: { id: "order_1" },
      requestId: "orq_1",
      reversalId: "orv_1",
    })
  })

  it("starts over when it is opened from another request", async () => {
    fill(({ requestId }) => {
      const [first] = useState(requestId ?? "none")
      return <p>from {first}</p>
    })
    const router = show("?request=orq_1")
    await screen.findByText("from orq_1")
    await act(() => router.navigate("/orders/order_1/reversal"))

    expect(await screen.findByText("from none")).toBeTruthy()
  })

  describe.each([
    ["done", () => userEvent.click(screen.getByText("finish"))],
    ["close", () => userEvent.click(screen.getByText("leave"))],
    ["Escape", () => userEvent.keyboard("{Escape}")],
  ])("left by %s", (_, leave) => {
    it("goes to the order, and reads it, its returns and its exchanges again", async () => {
      const stale = await Promise.all(
        [
          ordersQueryKeys.list({ limit: 20 }),
          returnsQueryKeys.list({ order_id: "order_1" }),
          returnsQueryKeys.detail("return_1"),
          exchangesQueryKeys.list({ order_id: "order_1" }),
        ].map(keep)
      )
      fill(({ done, close }) => (
        <>
          <button onClick={done}>finish</button>
          <button onClick={close}>leave</button>
        </>
      ))
      const router = show()
      await screen.findByText("finish")
      await leave()

      await waitFor(() => expect(at(router)).toBe("/orders/order_1"))
      expect(stale.map((isStale) => isStale())).toEqual([
        true,
        true,
        true,
        true,
      ])
    })
  })

  it("asks before losing unsaved work, but not once it is done", async () => {
    fill(({ close, done, setUnsaved }) => (
      <>
        <button onClick={() => setUnsaved(true)}>type</button>
        <button onClick={close}>leave</button>
        <button onClick={done}>finish</button>
      </>
    ))
    const router = show()
    await userEvent.click(await screen.findByText("type"))
    await userEvent.click(screen.getByText("leave"))

    expect(await screen.findByText(PROMPT)).toBeTruthy()
    await userEvent.click(screen.getByText("actions.cancel"))
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull())
    expect(at(router)).toBe("/orders/order_1/reversal")

    await userEvent.click(screen.getByText("finish"))
    await waitFor(() => expect(at(router)).toBe("/orders/order_1"))
    expect(screen.queryByText(PROMPT)).toBeNull()
  })

  it.each(["done", "close"] as const)(
    "%s doesn't move whoever has left already",
    async (exit) => {
      let late: OrderReversalPartProps
      fill((props) => {
        late = props
        return <p>part</p>
      })
      const router = show()
      await screen.findByText("part")
      await userEvent.keyboard("{Escape}")
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
      await act(() => router.navigate("/list"))
      await act(async () => late[exit]())

      expect(at(router)).toBe("/list")
    }
  )

  it("says so when the part breaks, and offers core's form", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    fill(({ setUnsaved }) => {
      const [broken, setBroken] = useState(false)
      if (broken) {
        throw new Error("broken")
      }
      return (
        <button
          onClick={() => {
            setUnsaved(true)
            setBroken(true)
          }}
        >
          break
        </button>
      )
    })
    const router = show()
    await userEvent.click(await screen.findByText("break"))

    expect(await screen.findByText("errorBoundary.defaultTitle")).toBeTruthy()
    expect(screen.getByText("order page")).toBeTruthy()
    // Its work is lost already: nothing to ask.
    await userEvent.click(screen.getByText("orders.returns.create"))
    expect(await screen.findByText("core return form")).toBeTruthy()
    expect(at(router)).toBe("/orders/order_1/returns")
  })

  it("says when the order can't be read, inside the modal, and tries again", async () => {
    fill(() => <p>part</p>)
    mocks.retrieve.mockRejectedValue(new Error("down"))
    show()
    await userEvent.click(await screen.findByText("actions.retry"))
    expect(await screen.findByText("actions.retry")).toBeTruthy()

    mocks.retrieve.mockImplementation(async (id: string) => ({ order: { id } }))
    await userEvent.click(screen.getByText("actions.retry"))
    expect(await screen.findByText("part")).toBeTruthy()
  })

  it("says it takes too long when the read never answers", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    })
    fill(() => <p>part</p>)
    mocks.retrieve.mockImplementation(() => new Promise(() => {}))
    show()
    expect(await screen.findByText("labels.loading")).toBeTruthy()
    await act(async () => vi.advanceTimersByTime(10_000))

    mocks.retrieve.mockImplementation(async (id: string) => ({ order: { id } }))
    await userEvent.click(screen.getByText("actions.retry"))
    expect(await screen.findByText("part")).toBeTruthy()
  })

  it("leaves an ended session to the page, which asks to sign in", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    fill(() => <p>part</p>)
    mocks.retrieve.mockRejectedValue(
      new FetchError("Unauthorized", "Unauthorized", 401)
    )
    show()

    expect(await screen.findByText("order page is down")).toBeTruthy()
  })
})
