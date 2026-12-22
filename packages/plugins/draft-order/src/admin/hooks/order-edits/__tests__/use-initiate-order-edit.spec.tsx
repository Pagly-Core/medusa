// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  useConvertDraftOrder,
  useDraftOrderConfirmEdit,
  useDraftOrderRequestEdit,
} from "../../api/draft-orders"
import { ordersQueryKeys, useOrderPreview } from "../../api/orders"
import { useCancelOrderEdit } from "../use-cancel-order-edit"
import { useInitiateOrderEdit } from "../use-initiate-order-edit"

/** The draft on the server: one open edit at most, as in the core. */
const server = vi.hoisted(() => ({
  edit: null as string | null,
  begun: 0,
  failNext: null as "begin" | "confirm" | null,
  /** Holds the answer to a confirmation the server already did. */
  confirmAnswer: null as Promise<void> | null,
}))

vi.mock("../../../lib/queries/sdk", () => {
  const failing = (call: string) => {
    if (server.failNext === call) {
      server.failNext = null
      throw new Error(`${call} failed`)
    }
  }
  const open = () => {
    if (!server.edit) {
      throw new Error("no open edit")
    }
  }
  return {
    sdk: {
      admin: {
        order: {
          retrievePreview: async (id: string) => ({
            order: {
              id,
              order_change: server.edit ? { id: server.edit } : undefined,
            },
          }),
        },
        draftOrder: {
          beginEdit: async () => {
            failing("begin")
            if (server.edit) {
              throw new Error("an edit is already open")
            }
            server.begun++
            server.edit = `edit_${server.begun}`
            return {}
          },
          requestEdit: async () => {
            open()
            return {}
          },
          confirmEdit: async () => {
            failing("confirm")
            open()
            server.edit = null
            await server.confirmAnswer
            return {}
          },
          cancelEdit: async () => {
            open()
            server.edit = null
            return {}
          },
          convertToOrder: async () => {
            server.edit = null
            return {}
          },
        },
      },
    },
  }
})

/** What the items, shipping and promotions screens do with their edit. */
const Screen = () => {
  const { order: preview } = useOrderPreview("order_1")
  useInitiateOrderEdit({ preview })
  const { onCancel } = useCancelOrderEdit({ preview })
  const { mutateAsync: request } = useDraftOrderRequestEdit("order_1")
  const { mutateAsync: confirm } = useDraftOrderConfirmEdit("order_1")

  return (
    <>
      <p>open: {preview?.order_change?.id ?? "none"}</p>
      <button
        onClick={async () => {
          await request()
          await confirm().catch(() => {})
        }}
      >
        Save
      </button>
      <button onClick={() => onCancel()}>Close</button>
    </>
  )
}

let client: QueryClient

const openScreen = () =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/draft-orders/order_1/items"]}>
        <Routes>
          <Route path="/draft-orders/order_1/items" element={<Screen />} />
          <Route path="/draft-orders/order_1" element={<p>the draft</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }))
  })
/** Everything the screen asked for has been answered, and it did nothing more. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
const shows = (edit: string) =>
  waitFor(() => expect(screen.getByText(`open: ${edit}`)).toBeTruthy())

beforeEach(() => {
  Object.assign(server, {
    edit: null,
    begun: 0,
    failNext: null,
    confirmAnswer: null,
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => {
  cleanup()
  client.clear()
})

describe("the edit of a draft order's screen", () => {
  it("opens with the screen", async () => {
    openScreen()

    await shows("edit_1")
    expect(server.begun).toBe(1)
  })

  it("isn't followed by an empty one when it is saved", async () => {
    openScreen()
    await shows("edit_1")

    // The screen stays up while the page under it loads again.
    await press("Save")
    await settle()

    expect(server.edit).toBeNull()
    expect(server.begun).toBe(1)
  })

  it("isn't followed by an empty one when the draft is read before the save is answered", async () => {
    let answer = () => {}
    server.confirmAnswer = new Promise((resolve) => (answer = resolve))
    openScreen()
    await shows("edit_1")

    await press("Save")
    await act(() =>
      client.invalidateQueries({ queryKey: ordersQueryKeys.preview("order_1") })
    )
    await settle()
    expect(server.edit).toBeNull()

    await act(async () => answer())
    await settle()
    expect(server.edit).toBeNull()
    expect(server.begun).toBe(1)
  })

  it("isn't followed by an empty one when the screen is closed without saving", async () => {
    openScreen()
    await shows("edit_1")

    await press("Close")
    await settle()

    expect(server.edit).toBeNull()
    expect(server.begun).toBe(1)
  })

  it.each(["Save", "Close"])(
    "opens again when the screen is opened straight after %s",
    async (button) => {
      const first = openScreen()
      await shows("edit_1")
      await press(button)
      first.unmount()

      openScreen()

      await shows("edit_2")
      await settle()
      expect(server.begun).toBe(2)
    }
  )

  it("stays open when saving fails, and can be saved after", async () => {
    server.failNext = "confirm"
    openScreen()
    await shows("edit_1")

    await press("Save")
    await settle()
    expect(server.edit).toBe("edit_1")

    await press("Save")
    await settle()
    expect(server.edit).toBeNull()
    expect(server.begun).toBe(1)
  })

  it("opens again when another tab saved or closed it, so this screen can go on", async () => {
    openScreen()
    await shows("edit_1")

    server.edit = null
    await act(() =>
      client.invalidateQueries({ queryKey: ordersQueryKeys.preview("order_1") })
    )

    await shows("edit_2")
    expect(server.begun).toBe(2)
  })

  it("opens again when another tab closed it after a save failed here", async () => {
    server.failNext = "confirm"
    openScreen()
    await shows("edit_1")
    await press("Save")
    await settle()

    server.edit = null
    await act(() =>
      client.invalidateQueries({ queryKey: ordersQueryKeys.preview("order_1") })
    )

    await shows("edit_2")
  })

  it("uses the one another tab has open", async () => {
    server.edit = "edit_other"
    openScreen()

    await shows("edit_other")
    await settle()
    expect(server.begun).toBe(0)
  })

  it("can open on the next screen after it failed to open", async () => {
    server.failNext = "begin"
    const first = openScreen()
    await waitFor(() => expect(screen.getByText("the draft")).toBeTruthy())
    expect(server.edit).toBeNull()
    first.unmount()

    openScreen()

    await shows("edit_1")
  })

  it("isn't shown any more once the draft is converted, which closes an empty one", async () => {
    server.edit = "edit_other"
    const Draft = () => {
      const { order: preview } = useOrderPreview("order_1")
      const { mutateAsync: convert } = useConvertDraftOrder("order_1")
      return (
        <>
          <p>open: {preview?.order_change?.id ?? "none"}</p>
          <button onClick={() => convert()}>Convert</button>
        </>
      )
    }
    render(
      <QueryClientProvider client={client}>
        <Draft />
      </QueryClientProvider>
    )
    await shows("edit_other")

    await press("Convert")

    await shows("none")
  })
})
