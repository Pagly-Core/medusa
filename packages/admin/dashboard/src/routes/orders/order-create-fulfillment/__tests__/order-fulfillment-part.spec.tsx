// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ComponentType, lazy, useState } from "react"
import { Outlet, RouterProvider, createMemoryRouter } from "react-router-dom"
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
    coreForm: vi.fn(),
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../lib/client", () => ({
  sdk: { admin: { order: { retrieve: mocks.retrieve } } },
}))

vi.mock("../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => mocks.zones[zone] ?? [],
  }),
}))

vi.mock("../components/order-create-fulfillment-form", () => ({
  OrderCreateFulfillmentForm: (props: { requiresShipping: boolean }) => {
    mocks.coreForm(props)
    return <div>core form</div>
  },
}))

import { RouteFocusModal } from "../../../../components/modals"
import { ordersQueryKeys, useOrder } from "../../../../hooks/api/orders"
import { queryClient } from "../../../../lib/query-client"
import { OrderCreateFulfillment } from "../order-create-fulfillments"

/**
 * Pagly: a plugin part in `order.fulfillment` replaces the preparation form,
 * in the same route and modal. It can't reach the modal, so `close`, `done`
 * and `setUnsaved` do for it what the form does for itself.
 */
type PartProps = {
  order: { id: string }
  requiresShipping: boolean
  close: () => void
  done: () => void
  useCoreForm: () => void
  setUnsaved: (unsaved: boolean) => void
}

const ORDER = {
  id: "order_1",
  items: [
    {
      id: "item_1",
      requires_shipping: true,
      quantity: 1,
      detail: { fulfilled_quantity: 0 },
    },
  ],
}

const fill = (Part: ComponentType<PartProps>, ...more: ComponentType[]) => {
  mocks.zones = { "order.fulfillment": [Part, ...more] }
}

/** The order page under the modal: it reads the order, as the real one does. */
const OrderPage = () => {
  useOrder("order_1", { fields: "id" })
  return (
    <div>
      <p>order page</p>
      <Outlet />
    </div>
  )
}

const show = (search = "?requires_shipping=true") => {
  const router = createMemoryRouter(
    [
      {
        path: "/orders/:id",
        element: <OrderPage />,
        errorElement: <p>order page is down</p>,
        children: [
          { path: "fulfillment", element: <OrderCreateFulfillment /> },
        ],
      },
      { path: "/list", element: <p>list</p> },
    ],
    { initialEntries: [`/orders/order_1/fulfillment${search}`] }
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

const open = async (search?: string) => {
  const router = show(search)
  await screen.findByRole("dialog")
  return router
}

/** Every open read of the order again, as after anything that changes it. */
const readAgain = () =>
  act(async () => {
    await queryClient.invalidateQueries({ queryKey: ordersQueryKeys.all })
    // The pages are told a moment after the answer.
    await new Promise((told) => setTimeout(told, 0))
  })

const PROMPT = "general.unsavedChangesTitle"
const pageReads = () =>
  mocks.retrieve.mock.calls.filter(([, query]) => query.fields === "id").length

beforeEach(() => {
  mocks.zones = {}
  mocks.retrieve.mockImplementation(async (id: string) => ({
    order: { ...ORDER, id },
  }))
  const { queries } = queryClient.getDefaultOptions()
  queryClient.setDefaultOptions({ queries: { ...queries, retry: false } })
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.restoreAllMocks()
  mocks.retrieve.mockReset()
  mocks.coreForm.mockReset()
})

describe("a plugin part in order.fulfillment", () => {
  it("leaves core's form alone while no plugin fills the zone", async () => {
    await open()

    expect(await screen.findByText("core form")).toBeTruthy()
  })

  it("replaces core's form in the same modal, with the order and what it prepares", async () => {
    const seen = vi.fn()
    fill((props) => {
      seen(props)
      return <p>part</p>
    })
    await open()

    expect((await screen.findByRole("dialog")).textContent).toContain("part")
    expect(screen.queryByText("core form")).toBeNull()
    expect(seen.mock.lastCall![0]).toMatchObject({
      order: { id: "order_1" },
      requiresShipping: true,
    })
  })

  it("draws the first part only: two would prepare the order twice", async () => {
    fill(
      () => <p>first</p>,
      () => <p>second</p>
    )
    await open()

    expect(await screen.findByText("first")).toBeTruthy()
    expect(screen.queryByText("second")).toBeNull()
  })

  it("done goes back to the order without asking, and reads it again", async () => {
    fill(({ done, setUnsaved }) => (
      <button
        onClick={() => {
          setUnsaved(true)
          done()
        }}
      >
        finish
      </button>
    ))
    const router = await open()
    await userEvent.click(await screen.findByText("finish"))

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/orders/order_1")
    )
    expect(screen.queryByText(PROMPT)).toBeNull()
    await waitFor(() => expect(pageReads()).toBe(2))
  })

  describe.each([
    ["done", () => userEvent.click(screen.getByText("finish"))],
    ["Escape", () => userEvent.keyboard("{Escape}")],
  ])("left by %s", (_, leave) => {
    it("reads this order again wherever it is kept, once, and leaves the rest for when it is seen", async () => {
      const kept = (queryKey: readonly unknown[]) => {
        const read = vi.fn(async () => ({}))
        return queryClient
          .prefetchQuery({ queryKey, queryFn: read })
          .then(() => ({
            reads: () => read.mock.calls.length,
            stale: () => queryClient.getQueryState(queryKey)!.isInvalidated,
          }))
      }
      const own = await Promise.all(
        [
          ordersQueryKeys.detail("order_1"),
          ordersQueryKeys.preview("order_1"),
          ordersQueryKeys.changes("order_1"),
        ].map(kept)
      )
      const rest = await Promise.all(
        [
          ordersQueryKeys.detail("order_2"),
          ordersQueryKeys.list({ limit: 20 }),
        ].map(kept)
      )
      fill(({ done }) => <button onClick={done}>finish</button>)
      const router = await open()
      await screen.findByText("finish")
      await leave()

      await waitFor(() =>
        expect(router.state.location.pathname).toBe("/orders/order_1")
      )
      await waitFor(() => expect(queryClient.isFetching()).toBe(0))
      expect(own.map(({ reads }) => reads())).toEqual([2, 2, 2])
      expect(rest.map(({ reads }) => reads())).toEqual([1, 1])
      expect(rest.map(({ stale }) => stale())).toEqual([true, true])
      expect(pageReads()).toBe(2)
    })
  })

  it("opened again, starts from what was prepared before it was closed", async () => {
    fill(({ order }) => {
      const [start] = useState(
        (order as unknown as typeof ORDER).items[0].detail.fulfilled_quantity
      )
      return <p>starts from {start}</p>
    })
    const router = await open()
    await screen.findByText("starts from 0")

    // A parcel was made, and the answer takes a moment.
    mocks.retrieve.mockImplementation(async (id: string) => {
      await new Promise((answer) => setTimeout(answer, 30))
      return {
        order: {
          id,
          items: [{ ...ORDER.items[0], detail: { fulfilled_quantity: 1 } }],
        },
      }
    })
    await userEvent.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await act(() => router.navigate("/orders/order_1/fulfillment"))

    expect((await screen.findByText(/starts from/)).textContent).toBe(
      "starts from 1"
    )
  })

  it.each(["done", "close"] as const)(
    "%s doesn't move whoever has left already",
    async (exit) => {
      let late: PartProps
      fill((props) => {
        late = props
        return <p>part</p>
      })
      const router = await open()
      await screen.findByText("part")
      await userEvent.keyboard("{Escape}")
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
      await act(() => router.navigate("/list"))
      await waitFor(() => expect(queryClient.isFetching()).toBe(0))
      const before = mocks.retrieve.mock.calls.length

      await act(async () => late[exit]())
      await waitFor(() => expect(queryClient.isFetching()).toBe(0))

      expect(router.state.location.pathname).toBe("/list")
      // What was bought meanwhile shows when the order is seen again.
      expect(mocks.retrieve.mock.calls.length > before).toBe(exit === "done")
    }
  )

  it("is asked for the lines that don't ship when the address says so", async () => {
    const seen = vi.fn()
    fill((props) => {
      seen(props.requiresShipping)
      return <p>part</p>
    })
    await open("?requires_shipping=false")
    await screen.findByText("part")

    expect(seen).toHaveBeenLastCalledWith(false)
  })

  it("prepares the same lines from opening to closing, whatever is prepared meanwhile", async () => {
    const seen = vi.fn()
    fill((props) => {
      seen(props.requiresShipping)
      return <p>part</p>
    })
    await open("")
    await screen.findByText("part")
    expect(seen).toHaveBeenLastCalledWith(true)

    mocks.retrieve.mockImplementation(async (id: string) => ({
      order: {
        id,
        items: [
          { ...ORDER.items[0], detail: { fulfilled_quantity: 1 } },
          { ...ORDER.items[0], id: "item_2", requires_shipping: false },
        ],
      },
    }))
    const before = seen.mock.calls.length
    await readAgain()

    await waitFor(() => expect(seen.mock.calls.length).toBeGreaterThan(before))
    expect(seen).toHaveBeenLastCalledWith(true)
  })

  it("starts over on another order", async () => {
    fill(({ order }) => {
      const [scanned, setScanned] = useState(0)
      return (
        <button onClick={() => setScanned(scanned + 1)}>
          {`${order.id}: ${scanned}`}
        </button>
      )
    })
    const router = await open()
    await screen.findByText("order_1: 0")
    await act(() => router.navigate("/orders/order_2/fulfillment"))
    await userEvent.click(await screen.findByText("order_2: 0"))
    await screen.findByText("order_2: 1")

    // Read before, so it opens at once: nothing goes away in between.
    await act(() => router.navigate("/orders/order_1/fulfillment"))
    expect(await screen.findByText(/order_1/)).toHaveProperty(
      "textContent",
      "order_1: 0"
    )
  })

  it("stays as it was when reading the order again fails", async () => {
    fill(() => {
      const [text, setText] = useState("")
      return (
        <input
          aria-label="note"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )
    })
    await open()
    await userEvent.type(await screen.findByLabelText("note"), "fragile")

    mocks.retrieve.mockRejectedValue(new Error("offline"))
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    await readAgain()

    expect(screen.queryByText("order page is down")).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>("note").value).toBe(
      "fragile"
    )
  })

  it("fails when there is no order to prepare", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    mocks.retrieve.mockRejectedValue(new Error("offline"))
    fill(() => <p>part</p>)
    show()

    expect(await screen.findByText("order page is down")).toBeTruthy()
  })

  it("can load on demand, inside the modal", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    fill(
      lazy(async () => ({
        default: () => <p>part</p>,
      })) as unknown as ComponentType<PartProps>
    )
    await open()

    expect((await screen.findByText("part")).closest("[role=dialog]")).toBeTruthy()
    expect(screen.getByText("order page")).toBeTruthy()
  })

  describe("on opening", () => {
    /** Opened with its order already read: the part is there with the modal. */
    const reopen = async () => {
      const router = await open()
      await screen.findByText("part")
      await userEvent.keyboard("{Escape}")
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
      await act(() =>
        router.navigate("/orders/order_1/fulfillment?requires_shipping=true")
      )
      await screen.findByText("part")
      return router
    }

    it("has the focus itself, so a scan's Enter never presses the X", async () => {
      fill(() => (
        <>
          <RouteFocusModal.Header />
          <p>part</p>
        </>
      ))
      const router = await reopen()

      expect(document.activeElement?.closest("[role=dialog]")).toBeTruthy()
      await userEvent.keyboard("7730000000017{Enter}")
      expect(router.state.location.pathname).toBe("/orders/order_1/fulfillment")
      expect(document.activeElement?.tagName).not.toBe("BUTTON")
    })

    it("leaves the focus where the part puts it", async () => {
      fill(() => (
        <>
          <RouteFocusModal.Header />
          <p>part</p>
          <input aria-label="code" autoFocus />
        </>
      ))
      await reopen()

      expect(document.activeElement).toBe(screen.getByLabelText("code"))
    })
  })

  it("close goes back to the order", async () => {
    fill(({ close }) => <button onClick={close}>leave</button>)
    const router = await open()
    await userEvent.click(await screen.findByText("leave"))

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/orders/order_1")
    )
  })

  it("asks before losing unsaved work, by close and by Escape", async () => {
    fill(({ close, setUnsaved }) => (
      <>
        <button onClick={() => setUnsaved(true)}>type</button>
        <button onClick={close}>leave</button>
      </>
    ))
    const router = await open()
    await userEvent.click(await screen.findByText("type"))
    await userEvent.click(screen.getByText("leave"))

    expect(await screen.findByText(PROMPT)).toBeTruthy()
    expect(router.state.location.pathname).toBe("/orders/order_1/fulfillment")

    await userEvent.click(screen.getByText("actions.cancel"))
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull())
    expect(screen.getByText("leave")).toBeTruthy()

    await userEvent.keyboard("{Escape}")
    await userEvent.click(await screen.findByText("actions.continue"))
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/orders/order_1")
    )
  })

  it("stops asking the moment the part says its work is saved", async () => {
    fill(({ close, setUnsaved }) => (
      <>
        <button onClick={() => setUnsaved(true)}>type</button>
        <button
          onClick={() => {
            setUnsaved(false)
            close()
          }}
        >
          save and leave
        </button>
      </>
    ))
    const router = await open()
    await userEvent.click(await screen.findByText("type"))
    await userEvent.click(screen.getByText("save and leave"))

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/orders/order_1")
    )
    expect(screen.queryByText(PROMPT)).toBeNull()
  })

  it("reads the order again however it is left: something may be prepared already", async () => {
    fill(() => <p>part</p>)
    const router = await open()
    await screen.findByText("part")
    expect(pageReads()).toBe(1)

    await userEvent.keyboard("{Escape}")
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/orders/order_1")
    )
    await waitFor(() => expect(pageReads()).toBe(2))
  })

  it("switches to core's own form, for the same lines", async () => {
    fill(({ useCoreForm }) => <button onClick={useCoreForm}>other way</button>)
    const router = await open("?requires_shipping=false")
    await userEvent.click(await screen.findByText("other way"))

    expect(await screen.findByText("core form")).toBeTruthy()
    expect(mocks.coreForm.mock.lastCall![0]).toMatchObject({
      order: { id: "order_1" },
      requiresShipping: false,
    })
    expect(router.state.location.pathname).toBe("/orders/order_1/fulfillment")
  })

  it("asks before core's form takes the place of unsaved work", async () => {
    fill(({ setUnsaved, useCoreForm }) => (
      <>
        <button onClick={() => setUnsaved(true)}>type</button>
        <button onClick={useCoreForm}>other way</button>
      </>
    ))
    const router = await open()
    await userEvent.click(await screen.findByText("type"))
    await userEvent.click(screen.getByText("other way"))

    expect(await screen.findByText(PROMPT)).toBeTruthy()
    await userEvent.click(screen.getByText("actions.cancel"))
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull())
    expect(screen.getByText("other way")).toBeTruthy()
    expect(screen.queryByText("core form")).toBeNull()

    await userEvent.click(screen.getByText("other way"))
    await userEvent.click(await screen.findByText("actions.continue"))
    expect(await screen.findByText("core form")).toBeTruthy()
    expect(screen.queryByText(PROMPT)).toBeNull()
    expect(router.state.location.pathname).toBe("/orders/order_1/fulfillment")
  })

  describe("that breaks", () => {
    const Breaking = ({ setUnsaved }: PartProps) => {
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
    }

    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => undefined)
      fill(Breaking)
    })

    it("keeps the order page, says so, and closes without asking", async () => {
      const router = await open()
      await userEvent.click(await screen.findByText("break"))

      expect(
        await screen.findByText("errorBoundary.defaultTitle")
      ).toBeTruthy()
      expect(screen.getByText("order page")).toBeTruthy()
      // Never core's form by itself: on a carrier's order it buys a label.
      expect(screen.queryByText("core form")).toBeNull()

      await userEvent.keyboard("{Escape}")
      await waitFor(() =>
        expect(router.state.location.pathname).toBe("/orders/order_1")
      )
      expect(screen.queryByText(PROMPT)).toBeNull()
    })

    it("offers core's form, so the order can still be prepared", async () => {
      await open()
      await userEvent.click(await screen.findByText("break"))
      await userEvent.click(
        await screen.findByText("orders.fulfillment.create")
      )

      expect(await screen.findByText("core form")).toBeTruthy()
    })
  })
})
