// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ReactNode, useState } from "react"
import { createMemoryRouter, RouterProvider } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

// Radix measures the radio group and select with ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any
// Radix Select reads pointer capture and scrolls its items into view.
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}
Element.prototype.scrollIntoView ??= () => {}

const mocks = vi.hoisted(() => ({ refund: vi.fn(), creditLine: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteDrawer: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})

vi.mock("../../../hooks/api", () => ({
  useRefundPayment: (_orderId: string, paymentId: string | undefined) => ({
    mutateAsync: (body: unknown) => mocks.refund(paymentId, body),
    isPending: false,
  }),
  useCreateOrderCreditLine: () => ({ mutateAsync: mocks.creditLine, isPending: false }),
}))

import { OrderBalanceSettlementForm } from "../order-balance-settlement"
import { CreateRefundForm } from "../order-create-refund/components/create-refund-form"

afterEach(() => {
  cleanup()
  localStorage.clear()
  mocks.refund.mockReset().mockResolvedValue(undefined)
  mocks.creditLine.mockReset().mockResolvedValue(undefined)
})

const PAYMENT_ID = "pay_01JABCDEFGHIJKLMNOPQRSTUVW"

const order = {
  id: "order_1",
  currency_code: "uyu",
  summary: { pending_difference: -500 },
  customer: { has_account: false },
  payment_collections: [
    {
      payments: [
        { id: PAYMENT_ID, amount: 500, currency_code: "uyu", provider_id: "pp_system_default", captured_at: "2026-11-20T13:19:00.000Z", refunds: [] },
      ],
    },
  ],
} as any

/** Two to choose from: the only one would come chosen. */
const severalPayments = {
  ...order,
  payment_collections: [
    {
      payments: [
        ...order.payment_collections[0].payments,
        { ...order.payment_collections[0].payments[0], id: "pay_other", amount: 300 },
      ],
    },
  ],
} as any

const renderAt = (element: JSX.Element, search = "") =>
  render(<RouterProvider router={createMemoryRouter([{ path: "*", element }], { initialEntries: [`/orders/order_1/refund${search}`] })} />)

// It says what it does, with the amount: "Reembolsar $ 100,00", or "Dar $ 100,00 de saldo".
const SUBMIT = /^orders\.(payment\.refund(Amount|Action)|creditLines\.give(Amount)?)$/

const save = () => fireEvent.click(screen.getByRole("button", { name: SUBMIT }))

const typeAmount = (value: string) => {
  const input = screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement
  fireEvent.change(input, { target: { value } })
}

// Pagly-Core/pagly-app#255: Guardar with no payment chosen sent
// POST /admin/payments/undefined/refund, and the only feedback was the
// server's English toast.
describe.each([
  ["the refund form", (search?: string) => renderAt(<CreateRefundForm order={severalPayments} />, search)],
  ["the balance settlement form", (search?: string) => renderAt(<OrderBalanceSettlementForm order={severalPayments} />, search)],
])("%s", (_, open) => {
  it("asks for the payment, and sends nothing, when none is chosen", async () => {
    open()
    typeAmount("100")

    save()

    expect(await screen.findByText("orders.payment.selectPaymentRequired")).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()
  })

  it("asks for an amount above zero, and sends nothing, when it is empty or zero", async () => {
    open(`?paymentId=${PAYMENT_ID}`)
    typeAmount("0")

    save()

    expect(await screen.findByText("orders.payment.refundAmountRequired")).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()
    // Still there to be pressed: the error says what is wrong, not a grey button.
    expect(screen.getByRole("button", { name: SUBMIT }).hasAttribute("disabled")).toBe(false)
  })

  // The issue's own steps: Guardar with nothing chosen, then a payment.
  it("refunds a payment chosen after a first Guardar with nothing chosen, at the amount it brings", async () => {
    open()

    save()
    expect(await screen.findByText("orders.payment.selectPaymentRequired")).toBeTruthy()

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
    fireEvent.click((await screen.findAllByRole("option"))[0])
    // The payment brings what is left to refund: nothing to type.
    // Guardar comes back once the form has nothing left to fix.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: SUBMIT }).hasAttribute("disabled")).toBe(false)
    )
    save()

    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
    expect(mocks.refund.mock.calls[0][0]).toBe(PAYMENT_ID)
  })

  it("names its button by what it does, with the amount once there is one", async () => {
    open(`?paymentId=${PAYMENT_ID}`)
    expect(screen.getByRole("button", { name: "orders.payment.refundAmount" })).toBeTruthy()

    typeAmount("")

    expect(await screen.findByRole("button", { name: "orders.payment.refundAction" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "actions.save" })).toBeNull()
  })

  it("offers what is left of a payment refunded in part, not all of it", async () => {
    const [collection] = order.payment_collections
    const part = {
      ...order,
      summary: { pending_difference: 0 },
      payment_collections: [{ payments: [{ ...collection.payments[0], refunds: [{ id: "ref_1", amount: 200 }] }] }],
    }
    renderAt(_ === "the refund form" ? <CreateRefundForm order={part} /> : <OrderBalanceSettlementForm order={part} />, `?paymentId=${PAYMENT_ID}`)

    await waitFor(() =>
      expect((screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement).value).toMatch(/^300/)
    )
  })

  it("can't choose a payment nobody was charged for", async () => {
    const [collection] = order.payment_collections
    const waiting = { ...order, payment_collections: [{ payments: [{ ...collection.payments[0], captured_at: null }] }] }
    renderAt(_ === "the refund form" ? <CreateRefundForm order={waiting} /> : <OrderBalanceSettlementForm order={waiting} />)

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
    expect((await screen.findByRole("option")).getAttribute("aria-disabled")).toBe("true")
  })

  it("refunds the chosen payment", async () => {
    open(`?paymentId=${PAYMENT_ID}`)
    typeAmount("100")

    save()

    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
    expect(mocks.refund.mock.calls[0][0]).toBe(PAYMENT_ID)
    expect(mocks.refund.mock.calls[0][1]).toEqual(expect.objectContaining({ amount: 100 }))
  })
})

describe("the balance settlement form, as credit for the customer", () => {
  it("names its button by what it gives", async () => {
    renderAt(<OrderBalanceSettlementForm order={{ ...order, customer: { has_account: true } }} />)
    fireEvent.click(screen.getAllByRole("radio")[1])
    expect(await screen.findByRole("button", { name: "orders.creditLines.giveAmount" })).toBeTruthy()

    typeAmount("")

    expect(await screen.findByRole("button", { name: "orders.creditLines.give" })).toBeTruthy()
  })

  it("asks for an amount above zero, and sends nothing, when it is empty", async () => {
    renderAt(<OrderBalanceSettlementForm order={{ ...order, customer: { has_account: true } }} />)
    fireEvent.click(screen.getAllByRole("radio")[1])
    typeAmount("")

    save()

    expect(await screen.findByText("orders.payment.refundAmountRequired")).toBeTruthy()
    expect(mocks.creditLine).not.toHaveBeenCalled()
  })
})

// Pagly: an address naming a payment the order doesn't have (a stale or
// edited link) crashed the drawer on `payment!.amount`. It offers the
// order's payments instead (review of Pagly-Core/medusa#89).
describe("the refund form opened for a payment the order doesn't have", () => {
  it("offers the order's payments and sends nothing until one is chosen", async () => {
    renderAt(<CreateRefundForm order={severalPayments} />, "?paymentId=pay_not_this_orders")
    typeAmount("100")

    save()

    expect(await screen.findByText("orders.payment.selectPaymentRequired")).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()
  })
})

// A gift card the order bought paid 200 of another order: of the 500, the
// store keeps those 200, and the server refuses more than the other 300.
describe("a gift card of the order was spent in part", () => {
  const gives = {
    back: [
      { to: "payment", amount: 300, payment_id: PAYMENT_ID, brand: null, last4: null },
    ],
    kept: 200,
    cards: [{ orders: [{ number: "1002" }] }],
  } as any
  const cancelled = { back: [], kept: 500, cards: [] } as any
  const customers = { ...order, customer: { has_account: true } }
  const amount = () =>
    (screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement).value

  it.each([
    ["the refund form", (of: any) => <CreateRefundForm order={order} gives={of} />],
    ["the balance settlement form", (of: any) => <OrderBalanceSettlementForm order={order} gives={of} />],
  ])("%s takes no more than the payment has left without it", async (_, form) => {
    renderAt(form(gives))
    await waitFor(() => expect(Number(amount())).toBe(300))

    typeAmount("400")
    save()
    expect(await screen.findByText("orders.payment.refundOverLeft")).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()

    typeAmount("300")
    save()
    await waitFor(() =>
      expect(mocks.refund).toHaveBeenCalledWith(PAYMENT_ID, expect.objectContaining({ amount: 300 }))
    )
  })

  it.each([
    ["the refund form", <CreateRefundForm order={order} gives={cancelled} />],
    ["the balance settlement form", <OrderBalanceSettlementForm order={order} gives={cancelled} />],
  ])("%s says when all of it was spent", async (_, form) => {
    renderAt(form)
    typeAmount("100")
    save()

    expect(await screen.findByText("orders.payment.refundNothingLeft")).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()
  })

  // Canceling would give it all back to the first one. The server only asks
  // that the order gives back no more than 300, whichever payment it is from.
  it.each([
    ["the refund form", <CreateRefundForm order={severalPayments} gives={gives} />],
    ["the balance settlement form", <OrderBalanceSettlementForm order={severalPayments} gives={gives} />],
  ])("%s takes from another payment what the order can still give back", async (_, form) => {
    renderAt(form, "?paymentId=pay_other")
    // All it has left, which the order can still give back.
    await waitFor(() => expect(Number(amount())).toBe(300))
    typeAmount("100")
    save()

    await waitFor(() =>
      expect(mocks.refund).toHaveBeenCalledWith("pay_other", expect.objectContaining({ amount: 100 }))
    )
  })

  // The order and its payment, read again, count it as given: the server knows it is the same one.
  it.each([
    ["the refund form", (of: any, read: any) => <CreateRefundForm order={read} gives={of} />],
    ["the balance settlement form", (of: any, read: any) => <OrderBalanceSettlementForm order={read} gives={of} />],
  ])("%s sends again a refund whose answer was lost", async (_, form) => {
    mocks.refund.mockRejectedValue(new Error("Failed to fetch"))
    const Page = () => {
      const [isRead, setIsRead] = useState(false)
      const payment = order.payment_collections[0].payments[0]
      const read = {
        ...order,
        payment_collections: [{ payments: [{ ...payment, refunds: [{ id: "ref_1", amount: 300 }] }] }],
      }
      return (
        <>
          {isRead ? form({ ...gives, back: [] }, read) : form(gives, order)}
          <button onClick={() => setIsRead(true)}>read again</button>
        </>
      )
    }
    renderAt(<Page />)
    typeAmount("300")
    save()
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByText("read again"))
    save()
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(2))

    // Another amount is another refund.
    typeAmount("200")
    save()
    expect(await screen.findByText("orders.payment.refundNothingLeft")).toBeTruthy()
    expect(mocks.refund).toHaveBeenCalledTimes(2)
  })

  it("gives no more saldo than can still go back", async () => {
    renderAt(<OrderBalanceSettlementForm order={customers} gives={gives} />)
    fireEvent.click(screen.getAllByRole("radio")[1])

    typeAmount("400")
    save()
    expect(await screen.findByText("orders.creditLines.giveOverLeft")).toBeTruthy()
    expect(mocks.creditLine).not.toHaveBeenCalled()

    typeAmount("300")
    save()
    await waitFor(() =>
      expect(mocks.creditLine).toHaveBeenCalledWith(expect.objectContaining({ amount: -300 }))
    )
  })

  it("leaves saldo over what is owed to the server's question when no card was spent", async () => {
    renderAt(<OrderBalanceSettlementForm order={customers} gives={{ ...gives, kept: 0, cards: [] }} />)
    fireEvent.click(screen.getAllByRole("radio")[1])
    typeAmount("400")
    save()

    await waitFor(() =>
      expect(mocks.creditLine).toHaveBeenCalledWith(expect.objectContaining({ amount: -400 }))
    )
  })
})
