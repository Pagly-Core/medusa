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
  preview: vi.fn(),
  left: vi.fn(),
  close: { current: (_done: boolean) => {} },
  prompt: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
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
vi.mock("../../../../lib/client", () => ({
  sdk: { admin: { order: { retrievePreview: mocks.preview } } },
}))
vi.mock("../../../../hooks/api/order-edits", () => {
  const as = (mutateAsync: unknown) => () => ({ mutateAsync, isPending: false })
  return {
    useCancelOrderEdit: () => ({ mutateAsync: mocks.cancelled }),
    useRequestOrderEdit: as(mocks.request),
    useConfirmOrderEdit: as(mocks.confirm),
  }
})
vi.mock("../../../../hooks/api/orders", () => ({
  useUpdateOrderChange: () => ({ mutateAsync: mocks.note }),
}))
vi.mock(
  "../components/order-edit-create-form/order-edit-items-section",
  () => ({ OrderEditItemsSection: () => null })
)

import { OrderEditCreateForm } from "../components/order-edit-create-form"

/** An order of `total`, with `paid` in, that would end at `next`. */
const show = ({
  total,
  paid,
  next,
}: {
  total: number
  paid: number
  next: number
}) => {
  const isApplying = { current: false }
  const { unmount } = render(
    <OrderEditCreateForm
      isApplying={isApplying}
      order={{ id: "order_1", currency_code: "uyu", total } as any}
      preview={
        {
          order_change: { id: "ordch_1" },
          total: next,
          summary: {
            transaction_total: paid,
            pending_difference: next - paid,
          },
        } as any
      }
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
  mocks.prompt.mockResolvedValue(true)
  mocks.preview.mockResolvedValue({
    order: { order_change: { id: "ordch_1" } },
  })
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

  it("says that it went when only the answer got lost", async () => {
    mocks.confirm.mockRejectedValue(refusal("Failed to fetch"))
    mocks.preview.mockResolvedValue({ order: { order_change: null } })
    const isApplying = show({ total: 9800, paid: 9800, next: 10400 })
    press()

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    expect(mocks.toast.success).toHaveBeenCalledWith(
      "orders.edits.toast.confirmedSuccessfully"
    )
    expect(mocks.toast.error).not.toHaveBeenCalled()
    expect(isApplying.current).toBe(true)
  })

  it("stays open when the answer got lost and the edit is still there, or nobody knows", async () => {
    mocks.confirm.mockRejectedValue(refusal("Failed to fetch"))
    const isApplying = show({ total: 9800, paid: 9800, next: 10400 })
    press()
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(isApplying.current).toBe(false))

    mocks.preview.mockRejectedValue(refusal("Failed to fetch"))
    press()
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(2))
    expect(mocks.left).not.toHaveBeenCalled()
    expect(mocks.toast.success).not.toHaveBeenCalled()
  })

  it("closes, saying why, when somebody else took the edit away", async () => {
    mocks.request.mockRejectedValue(refusal("No hay una edición", 400))
    mocks.preview.mockResolvedValue({ order: { order_change: null } })
    show({ total: 9800, paid: 9800, next: 10400 })
    press()

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    expect(mocks.toast.error).toHaveBeenCalledWith("general.error", {
      description: "No hay una edición",
    })
    expect(mocks.toast.success).not.toHaveBeenCalled()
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
