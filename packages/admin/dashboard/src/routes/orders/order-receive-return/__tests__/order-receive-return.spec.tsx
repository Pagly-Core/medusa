// @vitest-environment jsdom
import { toast } from "@medusajs/ui"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const read = vi.hoisted(() => ({
  preview: undefined as any,
  items: [] as any[],
  orderIsQuiet: false,
  returnIsQuiet: false,
}))
const confirm = vi.hoisted(() => vi.fn())
const begin = vi.hoisted(() => vi.fn())
const add = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())
const addDamaged = vi.hoisted(() => vi.fn())
const error = vi.spyOn(toast, "error")

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteDrawer: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("../../../../hooks/api", () => ({
  useStockLocation: () => ({}),
}))
vi.mock("../../../../hooks/api/orders", () => ({
  // The order says it only when asked.
  useOrder: (_id: string, { fields }: { fields: string }) => ({
    order: {
      id: "order_1",
      currency_code: "uyu",
      ...(fields.includes("no_notification") && {
        no_notification: read.orderIsQuiet,
      }),
      items: [line("mug"), line("cap")],
    },
  }),
  useOrderPreview: () => ({ order: read.preview }),
}))
vi.mock("../../../../hooks/api/returns", () => {
  const mutation = (fn: any) => () => ({ mutateAsync: fn })

  return {
    useReturn: () => ({
      return: {
        id: "ret_1",
        items: read.items,
        no_notification: read.returnIsQuiet,
      },
    }),
    useInitiateReceiveReturn: mutation(begin),
    useAddReceiveItems: mutation(add),
    useUpdateReceiveItem: mutation(update),
    useConfirmReturnReceive: mutation(confirm),
    useCancelReceiveReturn: mutation(vi.fn()),
    useRemoveReceiveItems: mutation(vi.fn()),
    useAddDismissItems: mutation(addDamaged),
    useUpdateDismissItem: mutation(vi.fn()),
    useRemoveDismissItem: mutation(vi.fn()),
  }
})

import { OrderReceiveReturn } from "../order-receive-return"

/** Five were bought of each. */
function line(id: string, actions: any[] = []) {
  return {
    id,
    title: id,
    product_title: id,
    quantity: 5,
    detail: { return_received_quantity: 1 },
    actions,
  }
}

const page = () => (
  <MemoryRouter initialEntries={["/orders/order_1/returns/ret_1/receive"]}>
    <Routes>
      <Route
        path="/orders/:id/returns/:return_id/receive"
        element={<OrderReceiveReturn />}
      />
    </Routes>
  </MemoryRouter>
)
const show = () => render(page())

beforeEach(() => {
  // Two mugs of three are still to come; the cap is back.
  read.items = [
    { item_id: "mug", quantity: 3, received_quantity: 1 },
    { item_id: "cap", quantity: 1, received_quantity: 1 },
  ]
  begin.mockReset().mockResolvedValue({ return: { items: read.items } })
  add.mockReset().mockResolvedValue({})
  update.mockReset().mockResolvedValue({})
  addDamaged.mockReset().mockResolvedValue({})
  confirm.mockReset().mockResolvedValue({})
  read.orderIsQuiet = false
  read.returnIsQuiet = false
  error.mockReset()
})
afterEach(cleanup)

describe("receiving the rest of a return", () => {
  it("starts with what is still to come", async () => {
    read.preview = { id: "order_1", items: [], summary: {}, total: 0 }
    show()

    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({ items: [{ id: "mug", quantity: 2 }] })
    )
    expect(add).toHaveBeenCalledTimes(1)
  })

  describe("once begun", () => {
    beforeEach(() => {
      read.preview = {
        id: "order_1",
        order_change: { change_type: "return_receive" },
        items: [
          line("mug", [
            {
              id: "act_1",
              action: "RECEIVE_RETURN_ITEM",
              details: { quantity: 2 },
            },
          ]),
          line("cap"),
        ],
        summary: {},
        total: 0,
      }
    })

    it("lists the lines still to come, each with how many", () => {
      show()

      expect(screen.getByText("2x")).toBeTruthy()
      expect(screen.getAllByRole("textbox")).toHaveLength(1)
      expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(
        "2"
      )
    })

    it("counts the damaged ones in what it takes", async () => {
      read.preview.items[0].actions = [
        {
          id: "act_1",
          action: "RECEIVE_RETURN_ITEM",
          details: { quantity: 1 },
        },
        {
          id: "act_2",
          action: "RECEIVE_DAMAGED_RETURN_ITEM",
          details: { quantity: 1 },
        },
      ]
      show()
      const input = screen.getByRole("textbox") as HTMLInputElement

      fireEvent.change(input, { target: { value: "2" } })
      fireEvent.blur(input)

      await waitFor(() => expect(error).toHaveBeenCalled())
      expect(input.value).toBe("1")
      expect(update).not.toHaveBeenCalled()
    })

    it("counts the good ones in how many can be damaged", async () => {
      read.preview.items[0].actions[0].details.quantity = 1
      show()
      fireEvent.click(document.querySelector("button[aria-haspopup=dialog]")!)
      const damaged = screen
        .getAllByRole("textbox", { hidden: true })
        .at(-1)!
      const type = (value: string) => {
        fireEvent.change(damaged, { target: { value } })
        fireEvent.blur(damaged)
      }

      // Two are still to come, and one of them is good.
      type("2")
      await waitFor(() =>
        expect(error).toHaveBeenCalledWith(
          "orders.returns.receive.toast.errorLargeDamagedValue"
        )
      )
      expect(addDamaged).not.toHaveBeenCalled()

      type("1")
      await waitFor(() =>
        expect(addDamaged).toHaveBeenCalledWith({
          items: [{ id: "mug", quantity: 1 }],
        })
      )
    })

    // The box started off, whatever the order said, and nothing read it: the
    // email went out all the same. Now that it is read, it starts as things are.
    it.each([
      ["tells the customer, as the order does", false, false, false],
      ["tells nobody on an order that emails nobody", true, false, true],
      ["tells nobody of a return opened quietly", false, true, true],
    ])("%s", async (_what, orderIsQuiet, returnIsQuiet, no_notification) => {
      Object.assign(read, { orderIsQuiet, returnIsQuiet })
      show()
      fireEvent.submit(document.querySelector("form")!)

      await waitFor(() =>
        expect(confirm).toHaveBeenCalledWith({ no_notification })
      )
    })

    it("takes no more than that, and goes back to what it was", async () => {
      show()
      const input = screen.getByRole("textbox") as HTMLInputElement

      fireEvent.change(input, { target: { value: "3" } })
      fireEvent.blur(input)

      await waitFor(() =>
        expect(error).toHaveBeenCalledWith(
          "orders.returns.receive.toast.errorLargeValue"
        )
      )
      expect(input.value).toBe("2")
      expect(update).not.toHaveBeenCalled()

      fireEvent.change(input, { target: { value: "1" } })
      fireEvent.blur(input)
      await waitFor(() =>
        expect(update).toHaveBeenCalledWith({ actionId: "act_1", quantity: 1 })
      )
    })

    it("keeps a quantity it couldn't read when another line is counted", async () => {
      read.items = [
        { item_id: "mug", quantity: 3, received_quantity: 1 },
        { item_id: "cap", quantity: 3, received_quantity: 1 },
      ]
      const { rerender } = show()
      const inputs = () => screen.getAllByRole<HTMLInputElement>("textbox")
      const unread = inputs().find((input) => input.value === "2")!
      fireEvent.change(unread, { target: { value: "1,5" } })
      fireEvent.blur(unread)
      expect(update).not.toHaveBeenCalled()

      // The other line's quantity is saved, and the whole order is read again.
      read.preview = {
        ...read.preview,
        items: [
          read.preview.items[0],
          line("cap", [
            {
              id: "act_2",
              action: "RECEIVE_RETURN_ITEM",
              details: { quantity: 1 },
            },
          ]),
        ],
      }
      rerender(page())

      await waitFor(() =>
        expect(inputs().map(({ value }) => value).sort()).toEqual(["1", "1,5"])
      )
      fireEvent.submit(document.querySelector("form")!)
      expect(confirm).not.toHaveBeenCalled()
    })
  })
})
