// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  confirm: vi.fn(),
  cancelled: vi.fn(),
  note: vi.fn(),
  again: vi.fn(),
  read: vi.fn(),
  left: vi.fn(),
  close: { current: (_done: boolean) => {} },
  prompt: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("@medusajs/ui", async (load) => ({
  ...((await load()) as object),
  toast: mocks.toast,
  usePrompt: () => mocks.prompt,
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: ({
        form,
        children,
        onClose,
      }: {
        form: any
        children?: ReactNode
        onClose: (done: boolean) => void
      }) => {
        mocks.close.current = onClose
        return <FormProvider {...form}>{children}</FormProvider>
      },
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: mocks.left }),
  }
})
vi.mock("../../../../lib/query-client", async () => {
  const { QueryClient } = await import("@tanstack/react-query")
  return { queryClient: new QueryClient() }
})
vi.mock("../../../../lib/client", () => ({
  sdk: { admin: { order: { retrievePreview: mocks.read } } },
}))
vi.mock("../../../../hooks/api/order-edits", () => {
  const as = (mutateAsync: unknown) => () => ({ mutateAsync, isPending: false })
  return {
    orderEditItemsKey: (id: string) => ["order-edit-items", id],
    useCancelOrderEdit: () => ({ mutateAsync: mocks.cancelled }),
    useRequestOrderEdit: as(mocks.request),
    useConfirmOrderEdit: as(mocks.confirm),
  }
})
vi.mock("../../../../hooks/api/orders", () => ({
  ordersQueryKeys: {
    preview: (id: string) => ["orders", "detail", id, "preview"],
  },
  useUpdateOrderChange: () => ({ mutateAsync: mocks.note }),
}))
vi.mock(
  "../components/order-edit-create-form/order-edit-items-section",
  () => ({ OrderEditItemsSection: () => null })
)

import { MutationObserver } from "@tanstack/react-query"
import { queryClient } from "../../../../lib/query-client"
import { OrderEditCreateForm } from "../components/order-edit-create-form"

/** An order of `total`, with `paid` in, that would end at `next`. */
const show = ({
  total,
  paid,
  next,
  items = [{ id: "item_1", actions: [{ action: "ITEM_UPDATE" }] }],
}: {
  total: number
  paid: number
  next: number
  items?: object[]
}) => {
  const isApplying = { current: false }
  const preview = {
    order_change: { id: "ordch_1" },
    total: next,
    items,
    summary: {
      transaction_total: paid,
      pending_difference: next - paid,
    },
  } as any
  mocks.read.mockResolvedValue({ order: preview })
  const { unmount } = render(
    <OrderEditCreateForm
      isApplying={isApplying}
      order={{ id: "order_1", currency_code: "uyu", total, items: [{}] } as any}
      preview={preview}
    />
  )
  return Object.assign(isApplying, { unmount })
}

/** An answer that comes when the test says so. */
const later = () => {
  let answer = () => {}
  const promise = new Promise<void>((done) => (answer = done))
  return { promise, answer: () => answer() }
}

const refusal = (message: string, status?: number) =>
  Object.assign(new Error(message), { status })

const press = () =>
  fireEvent.click(screen.getByRole("button", { name: "orders.edits.confirm" }))

/** A row of the totals: its words and its amount. */
const row = (label: string) =>
  screen.getByText(label).nextElementSibling?.textContent

beforeEach(() => {
  Object.values(mocks).forEach((mock) => {
    if ("mockReset" in mock) mock.mockReset()
  })
  mocks.toast.success.mockReset()
  mocks.toast.error.mockReset()
  mocks.toast.warning.mockReset()
  mocks.prompt.mockResolvedValue(true)
  queryClient.clear()
  vi.spyOn(queryClient, "invalidateQueries").mockImplementation(mocks.again)
})
afterEach(cleanup)

describe("confirming an order's edit", () => {
  it("applies it: nobody else has to accept it", async () => {
    show({ total: 9800, paid: 9800, next: 10400 })
    fireEvent.click(screen.getByRole("switch"))
    press()

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    // Asked for first, which keeps whether the customer is told.
    expect(mocks.request).toHaveBeenCalledWith({ no_notification: false })
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    expect(mocks.request.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.confirm.mock.invocationCallOrder[0]
    )
    expect(mocks.toast.success).toHaveBeenCalledWith(
      "orders.edits.toast.confirmedSuccessfully"
    )
  })

  // Asking for it reads the order again, which can come back applied before
  // the confirmation does.
  it("says that it is applying it before it asks for anything", async () => {
    const isApplying = show({ total: 9800, paid: 9800, next: 10400 })
    const said: boolean[] = []
    mocks.request.mockImplementation(() => said.push(isApplying.current))
    press()

    await waitFor(() => expect(mocks.left).toHaveBeenCalled())
    expect(said).toEqual([true])
    expect(isApplying.current).toBe(true)
  })

  it("cancels nothing when it is closed while it is being applied", async () => {
    const confirmed = later()
    mocks.confirm.mockReturnValue(confirmed.promise)
    const { unmount } = show({ total: 9800, paid: 9800, next: 10400 })
    press()
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    mocks.close.current(false)
    unmount()
    confirmed.answer()

    // It says that it went, and moves nobody: they are elsewhere by now.
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalled())
    expect(mocks.cancelled).not.toHaveBeenCalled()
    expect(mocks.left).not.toHaveBeenCalled()
  })

  it("cancels nothing when it is closed while its note is being saved", async () => {
    const saved = later()
    mocks.note.mockReturnValue(saved.promise)
    show({ total: 9800, paid: 9800, next: 10400 })
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Cambio de talle" },
    })
    press()
    await waitFor(() => expect(mocks.note).toHaveBeenCalled())
    mocks.close.current(false)
    saved.answer()

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    expect(mocks.cancelled).not.toHaveBeenCalled()
  })

  it("is applied once, however many times it is sent", async () => {
    const confirmed = later()
    mocks.confirm.mockReturnValue(confirmed.promise)
    show({ total: 9800, paid: 9800, next: 10400 })
    press()
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled())
    fireEvent.submit(
      screen
        .getByRole("button", { name: "orders.edits.confirm" })
        .closest("form")!
    )
    await new Promise((done) => setTimeout(done, 20))
    confirmed.answer()

    await waitFor(() => expect(mocks.left).toHaveBeenCalled())
    expect(mocks.prompt).toHaveBeenCalledTimes(1)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
  })

  it("asks once, however fast it is pressed again", async () => {
    let say = (_yes: boolean) => {}
    mocks.prompt.mockReturnValue(new Promise((done) => (say = done)))
    show({ total: 9800, paid: 9800, next: 10400 })
    press()
    press()
    await waitFor(() => expect(mocks.prompt).toHaveBeenCalled())
    await new Promise((done) => setTimeout(done, 20))
    say(true)

    await waitFor(() => expect(mocks.left).toHaveBeenCalled())
    expect(mocks.prompt).toHaveBeenCalledTimes(1)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["never came", undefined],
    ["was the server breaking", 504],
  ])(
    "closes on the order read again, and says that nobody knows, when the answer %s",
    async (_, status) => {
      mocks.confirm.mockRejectedValue(refusal("Failed to fetch", status))
      const isApplying = show({ total: 9800, paid: 9800, next: 10400 })
      press()

      await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
      expect(mocks.toast.warning).toHaveBeenCalledWith(
        "orders.edits.toast.unheard"
      )
      expect(mocks.toast.success).not.toHaveBeenCalled()
      expect(mocks.again).toHaveBeenCalledWith({
        queryKey: ["orders", "detail"],
      })
      // The page starts no other edit on its way out.
      expect(isApplying.current).toBe(true)
    }
  )

  it("applies nothing when nothing was changed, and says so", async () => {
    show({ total: 9800, paid: 9800, next: 9800, items: [{ id: "item_1" }] })
    press()

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(
        "orders.edits.nothingChanged"
      )
    )
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(mocks.request).not.toHaveBeenCalled()
  })

  // A quantity is saved as its field is left, which pressing this does.
  it("waits for a change being saved, and asks once the edit has it", async () => {
    const saved = later()
    show({ total: 9800, paid: 9800, next: 9800, items: [{ id: "item_1" }] })
    const saving = new MutationObserver(queryClient, {
      mutationKey: ["order-edit-items", "order_1"],
      mutationFn: () => saved.promise,
    }).mutate()
    press()
    await new Promise((done) => setTimeout(done, 20))
    expect(mocks.toast.error).not.toHaveBeenCalled()
    expect(mocks.prompt).not.toHaveBeenCalled()

    mocks.read.mockResolvedValue({
      order: { items: [{ id: "item_1", actions: [{ action: "ITEM_UPDATE" }] }] },
    })
    saved.answer()
    await saving

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
    expect(mocks.toast.error).not.toHaveBeenCalled()
  })

  it("goes by what it shows when the edit can't be read again", async () => {
    show({ total: 9800, paid: 9800, next: 10400 })
    mocks.read.mockRejectedValue(refusal("Failed to fetch"))
    press()

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
  })

  it("applies an edit that only takes a line away", async () => {
    show({ total: 9800, paid: 9800, next: 0, items: [] })
    press()

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
  })

  it("cancels the edit when it is closed before that, or after it failed", async () => {
    mocks.confirm.mockRejectedValue(refusal("No hay stock", 400))
    const isApplying = show({ total: 9800, paid: 9800, next: 10400 })
    mocks.close.current(false)
    expect(mocks.cancelled).toHaveBeenCalledTimes(1)

    press()
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled())
    // The page may start another once this one is gone.
    await waitFor(() => expect(isApplying.current).toBe(false))
    mocks.close.current(false)
    expect(mocks.cancelled).toHaveBeenCalledTimes(2)
  })

  it("stays open and says why when it can't be applied", async () => {
    mocks.confirm.mockRejectedValue(refusal("No hay stock", 400))
    show({ total: 9800, paid: 9800, next: 10400 })
    press()

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith("general.error", {
        description: "No hay stock",
      })
    )
    expect(mocks.left).not.toHaveBeenCalled()
    expect(mocks.toast.success).not.toHaveBeenCalled()
  })

  it("does nothing when the question is answered no", async () => {
    mocks.prompt.mockResolvedValue(false)
    show({ total: 9800, paid: 9800, next: 10400 })
    press()

    await waitFor(() => expect(mocks.prompt).toHaveBeenCalled())
    expect(mocks.request).not.toHaveBeenCalled()
    expect(mocks.confirm).not.toHaveBeenCalled()
  })
})

describe("an edit's totals", () => {
  // I-129: 10.400 down to 9.800 read "Diferencia estimada $ 0".
  it("says what is paid, so nothing left to collect adds up", () => {
    show({ total: 10400, paid: 9800, next: 9800 })

    expect(row("orders.edits.currentTotal")).toMatch(/10\D?400/)
    expect(row("orders.edits.newTotal")).toMatch(/9\D?800/)
    expect(row("orders.edits.amountPaid")).toMatch(/9\D?800/)
    expect(row("orders.edits.leftToCollect")).toMatch(/\D0\D/)
    expect(screen.queryByText("orders.exchanges.refundAmount")).toBeNull()
  })

  it("says what is left to collect", () => {
    show({ total: 9800, paid: 9800, next: 10400 })

    expect(row("orders.edits.leftToCollect")).toMatch(/600/)
  })

  it("says what goes back to the customer, with no sign", () => {
    show({ total: 10400, paid: 10400, next: 9800 })

    expect(row("orders.edits.toGiveBack")).toMatch(/600/)
    expect(row("orders.edits.toGiveBack")).not.toMatch(/[-−]/)
    expect(screen.queryByText("orders.edits.leftToCollect")).toBeNull()
  })
})
