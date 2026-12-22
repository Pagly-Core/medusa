// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ComponentType, useState } from "react"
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

import { useOrder } from "../../../../hooks/api/orders"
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

const open = async (search = "?requires_shipping=true") => {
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
  await screen.findByRole("dialog")
  return router
}

const PROMPT = "general.unsavedChangesTitle"
const pageReads = () =>
  mocks.retrieve.mock.calls.filter(([, query]) => query.fields === "id").length

beforeEach(() => {
  mocks.zones = {}
  mocks.retrieve.mockImplementation(async () => ({ order: ORDER }))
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
