// @vitest-environment jsdom
import {
  act,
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
  original: vi.fn(),
  added: vi.fn(),
  undone: vi.fn(),
  again: vi.fn(),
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
    StackedFocusModal: Object.assign(() => null, {
      Trigger: Pass,
      Content: Pass,
      Header: Pass,
      Footer: Pass,
    }),
    useStackedModal: () => ({ setIsOpen: () => {} }),
    useRouteModal: () => ({ handleSuccess: mocks.left }),
  }
})
vi.mock("../../../../lib/query-client", () => ({
  queryClient: { invalidateQueries: mocks.again },
}))
vi.mock("../../../../hooks/api/order-edits", () => {
  const as = (mutateAsync: unknown) => () => ({ mutateAsync, isPending: false })
  return {
    useAddOrderEditItems: as(vi.fn()),
    useCancelOrderEdit: as(mocks.cancelled),
    useConfirmOrderEdit: as(mocks.confirm),
    useRemoveOrderEditItem: as(mocks.undone),
    useRequestOrderEdit: as(mocks.request),
    useUpdateOrderEditAddedItem: as(mocks.added),
    useUpdateOrderEditOriginalItem: as(mocks.original),
  }
})
vi.mock("../../../../hooks/api/orders", () => ({
  useUpdateOrderChange: () => ({ mutateAsync: mocks.note }),
}))
vi.mock("../components/add-order-edit-items-table", () => ({
  AddOrderEditItemsTable: () => null,
}))

import { OrderEditCreateForm } from "../components/order-edit-create-form"

const LOWER = "orders.edits.validation.quantityLowerThanFulfillment"

const line = (id: string, title: string, sent = 0) => ({
  id,
  title,
  quantity: 5,
  detail: { fulfilled_quantity: sent },
  actions: [],
  adjustments: [],
})

/** An edit of two lines: five candles, two of them sent, and five mugs. */
const show = () => {
  render(
    <OrderEditCreateForm
      isApplying={{ current: false }}
      order={{ id: "order_1", currency_code: "uyu", total: 10 } as any}
      preview={
        {
          order_change: { id: "ordch_1" },
          total: 10,
          summary: { transaction_total: 0, pending_difference: 10 },
          items: [line("candle", "Vela", 2), line("mug", "Taza")],
        } as any
      }
    />
  )
}

const quantities = () => [
  ...document.querySelectorAll<HTMLInputElement>(
    'input:not([type="search"]):not([type="checkbox"])'
  ),
]

const type = (input: HTMLInputElement, text: string) => {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
}

const press = () =>
  fireEvent.click(screen.getByRole("button", { name: "orders.edits.confirm" }))

/** Long enough for whatever a press sets off. */
const settle = () => new Promise((done) => setTimeout(done, 30))

beforeEach(() => {
  Object.values(mocks).forEach((mock) => {
    if ("mockReset" in mock) mock.mockReset()
  })
  mocks.toast.error.mockReset()
  mocks.prompt.mockResolvedValue(true)
})
afterEach(cleanup)

describe("a quantity an order's edit refuses", () => {
  it.each([
    ["none", 1, "0"],
    ["as many as were sent", 0, "2"],
    ["fewer than were sent", 0, "1"],
    ["nothing", 1, ""],
  ])("%s: says so under it, and nothing is applied", async (_, index, text) => {
    show()
    type(quantities()[index], text)
    press()
    await settle()

    expect(quantities()[index].value).toBe(text)
    expect(screen.getByRole("alert").textContent).toBeTruthy()
    expect(mocks.original).not.toHaveBeenCalled()
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it("one that can't be read says so, and nothing is applied", async () => {
    show()
    type(quantities()[1], "1,2,3")
    press()
    await settle()

    expect(screen.getByRole("alert").textContent).toBeTruthy()
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it("stays in sight when the lines are searched", async () => {
    show()
    type(quantities()[1], "0")
    fireEvent.change(screen.getByPlaceholderText("fields.search"), {
      target: { value: "vela" },
    })
    press()
    await settle()

    expect(quantities()[1].value).toBe("0")
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it("one that couldn't be saved stops it too, and says why", async () => {
    mocks.original.mockRejectedValue(new Error("Sin stock"))
    show()
    type(quantities()[1], "7")
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Sin stock")
    )
    press()
    await settle()

    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it("waits for the last one to be saved before it asks", async () => {
    let refuse = (_: Error) => {}
    mocks.original.mockReturnValue(
      new Promise((_, reject) => (refuse = reject))
    )
    show()
    type(quantities()[1], "7")
    press()
    await settle()
    expect(mocks.prompt).not.toHaveBeenCalled()

    refuse(new Error("Sin stock"))
    await settle()
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it("is saved first when Ctrl+Enter is pressed in its field", async () => {
    let done = (_: object) => {}
    mocks.original.mockReturnValue(new Promise((resolve) => (done = resolve)))
    show()
    const quantity = quantities()[1]
    act(() => quantity.focus())
    fireEvent.change(quantity, { target: { value: "7" } })
    fireEvent.keyDown(quantity, { key: "Enter", ctrlKey: true })
    await settle()

    expect(mocks.original).toHaveBeenCalledWith({ quantity: 7, itemId: "mug" })
    expect(mocks.prompt).not.toHaveBeenCalled()

    done({})
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
  })

  it("is applied once it is put right", async () => {
    mocks.original.mockResolvedValue({})
    show()
    type(quantities()[0], "1")
    expect(screen.getByRole("alert").textContent).toBe(LOWER)
    type(quantities()[0], "3")
    press()

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
    expect(mocks.original).toHaveBeenCalledWith({
      quantity: 3,
      itemId: "candle",
    })
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("is forgotten when its line is taken out", async () => {
    mocks.original.mockResolvedValue({})
    show()
    type(quantities()[1], "0")
    fireEvent.pointerDown(
      screen.getAllByRole("button", { name: "" }).at(-1) as HTMLElement,
      { button: 0, ctrlKey: false }
    )
    fireEvent.click(await screen.findByText("actions.remove"))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    press()

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
  })
})
