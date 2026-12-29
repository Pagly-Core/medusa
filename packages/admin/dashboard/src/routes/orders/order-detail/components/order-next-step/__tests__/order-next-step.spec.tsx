// @vitest-environment jsdom
import { toast, TooltipProvider } from "@medusajs/ui"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useEffect } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  fulfillment,
  makeOrder,
  orderItem,
} from "../../../__fixtures__/order"
import { OrderNextStep } from "../order-next-step"

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))
const returns = vi.hoisted(() => ({ current: [] as any[] }))
const markCollectionAsPaid = vi.hoisted(() => vi.fn())
const markOrderAsPaid = vi.hoisted(() => vi.fn())
const prompt = vi.hoisted(() => vi.fn())
const closeReturn = vi.hoisted(() => vi.fn())
const warning = vi.spyOn(toast, "warning")
const success = vi.spyOn(toast, "success")

vi.mock("@medusajs/ui", async (original) => ({
  ...(await original<typeof import("@medusajs/ui")>()),
  usePrompt: () => prompt,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      key === "orders.nextStep.prepare.detail"
        ? `${values?.count} · ${values?.method}`
        : key === "general.items"
        ? `${values?.count} items`
        : key === "orders.payment.markAsPaidAmountChanged"
        ? `The amount is ${values?.amount}`
        : key,
    i18n: { language: "es" },
  }),
}))

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))

vi.mock("../../../../../../hooks/api/orders", () => ({
  useMarkOrderFulfillmentAsDelivered: () => ({ mutateAsync: vi.fn() }),
  useIsEmptyOrderEdit: (_: string, change?: { id: string }) =>
    change?.id === "ordch_empty",
}))

vi.mock("../../../../../../hooks/api/returns", () => ({
  useReturns: (query: any) => ({
    returns: returns.current.filter((r) =>
      [query.status].flat().includes(r.status ?? "requested")
    ),
  }),
  useCloseReturn: () => ({ mutateAsync: closeReturn }),
}))

vi.mock("../../../../../../hooks/api/payment-collections", () => ({
  useMarkPaymentCollectionAsPaid: () => ({ mutateAsync: markCollectionAsPaid }),
  useMarkOrderAsPaid: () => ({ mutateAsync: markOrderAsPaid }),
}))

vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({
    getRelativeDate: () => "ayer",
    getFullDate: () => "21 nov 2026",
  }),
}))

const cancelIt = vi.hoisted(() => vi.fn())
vi.mock("../../order-actions", () => ({
  useOrderActions: () => ({
    cancel: { label: "orders.actions.cancelOrder", onClick: cancelIt },
  }),
}))

vi.mock("../../active-order-return-section", () => ({
  ActiveOrderReturnSection: () => <div data-testid="active-return" />,
}))
vi.mock("../../active-order-exchange-section", () => ({
  ActiveOrderExchangeSection: () => null,
}))
vi.mock("../../active-order-claim-section", () => ({
  ActiveOrderClaimSection: () => null,
}))
vi.mock("../../order-active-edit-section", () => ({
  OrderActiveEditSection: () => <div data-testid="active-edit" />,
}))

beforeEach(() => {
  zones.current = {}
  returns.current = []
  markCollectionAsPaid.mockReset().mockResolvedValue({})
  markOrderAsPaid.mockReset().mockResolvedValue({})
  prompt.mockReset().mockResolvedValue(true)
  closeReturn.mockReset().mockResolvedValue({})
  warning.mockReset()
  success.mockReset()
})

afterEach(() => {
  cleanup()
})

const renderStep = (
  order: any,
  orderPreview: any = { id: order.id },
  props: Record<string, unknown> = {}
) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <OrderNextStep order={order} orderPreview={orderPreview} {...props} />
      </TooltipProvider>
    </MemoryRouter>
  )

const shipped = (over: Record<string, unknown> = {}) =>
  makeOrder({
    fulfillment_status: "shipped",
    items: [
      orderItem("item_mug", {
        detail: { fulfilled_quantity: 2, shipped_quantity: 2 },
      }),
    ],
    fulfillments: [
      fulfillment("ful_1", {
        shipped_at: "2026-11-21T10:00:00.000Z",
        items: [{ line_item_id: "item_mug", quantity: 2 }],
        labels: [{ tracking_number: "2209 4471 03", tracking_url: null }],
      }),
    ],
    ...over,
  })

describe("OrderNextStep", () => {
  it("offers to prepare an order with items still to send", () => {
    renderStep(makeOrder())

    expect(screen.getByText("orders.nextStep.prepare.title")).toBeTruthy()
    const action = screen.getByRole("link", {
      name: "orders.nextStep.prepare.action",
    })
    expect(action.getAttribute("href")).toBe(
      "/orders/order_1/fulfillment?requires_shipping=true"
    )
  })

  it("names every method the order ships with, each once, and never a return's", () => {
    const [method] = makeOrder().shipping_methods
    renderStep(
      makeOrder({
        shipping_methods: [
          { ...method, id: "sm_1", name: "Envío de árbol" },
          { ...method, id: "sm_2", name: "Envío de adornos" },
          {
            ...method,
            id: "sm_exc",
            name: "Envío de árbol",
            detail: { exchange_id: "exc_1" },
          },
          {
            ...method,
            id: "sm_ret",
            name: "Retiro en domicilio",
            detail: { return_id: "ret_1" },
          },
        ],
      })
    )

    expect(
      screen.getByText(/^\d+ · Envío de árbol \+ Envío de adornos$/)
    ).toBeTruthy()
  })

  it("names none of several methods once part of the order was prepared, and keeps the count", () => {
    const [method] = makeOrder().shipping_methods
    renderStep(
      makeOrder({
        items: [
          orderItem("item_ornaments", { detail: { fulfilled_quantity: 2 } }),
          orderItem("item_tree"),
        ],
        shipping_methods: [
          { ...method, id: "sm_1", name: "Envío de árbol" },
          { ...method, id: "sm_2", name: "Envío de adornos" },
        ],
      })
    )

    expect(screen.getByText("2 items")).toBeTruthy()
    expect(screen.queryByText(/Envío de/)).toBeNull()
  })

  it("keeps naming the order's only method once part of it was prepared, an exchange by the same one included", () => {
    const [method] = makeOrder().shipping_methods
    renderStep(
      makeOrder({
        items: [
          orderItem("item_mug", { detail: { fulfilled_quantity: 1 } }),
          orderItem("item_apron", { detail: { fulfilled_quantity: 2 } }),
        ],
        shipping_methods: [
          method,
          { ...method, id: "sm_exc", detail: { exchange_id: "exc_1" } },
          {
            ...method,
            id: "sm_ret",
            name: "Retiro en domicilio",
            detail: { return_id: "ret_1" },
          },
        ],
      })
    )

    expect(screen.getByText("1 · UES a domicilio")).toBeTruthy()
  })

  it("still names several methods when all that was prepared is a line that doesn't ship", () => {
    const [method] = makeOrder().shipping_methods
    renderStep(
      makeOrder({
        items: [
          orderItem("item_tree"),
          orderItem("item_ornaments"),
          orderItem("item_service", {
            requires_shipping: false,
            detail: { fulfilled_quantity: 2 },
          }),
        ],
        shipping_methods: [
          { ...method, id: "sm_1", name: "Envío de árbol" },
          { ...method, id: "sm_2", name: "Envío de adornos" },
        ],
      })
    )

    expect(
      screen.getByText("4 · Envío de árbol + Envío de adornos")
    ).toBeTruthy()
  })

  it("names no method for products that don't ship, only their count", () => {
    renderStep(
      makeOrder({
        items: [
          orderItem("item_mug", { detail: { fulfilled_quantity: 2 } }),
          orderItem("item_service", { requires_shipping: false }),
        ],
      })
    )

    expect(screen.getByText("2 items")).toBeTruthy()
    expect(screen.queryByText(/UES a domicilio/)).toBeNull()
  })

  it("counts the products of an order without a shipping method", () => {
    renderStep(makeOrder({ shipping_methods: [] }))

    expect(screen.getByText("3 items")).toBeTruthy()
  })

  it("gives a plugin's next step the order and a claim, and hides its own step while it is claimed", () => {
    const seen: any[] = []
    const Request = ({ data, claim }: any) => {
      seen.push(data)
      useEffect(() => claim(true), [claim])
      return <div data-testid="customer-request" />
    }
    zones.current = { "order.details.next": [Request] }

    renderStep(makeOrder())

    expect(screen.getByTestId("customer-request")).toBeTruthy()
    expect(seen[0].id).toBe("order_1")
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  it("keeps its own step when a plugin part has nothing to ask", () => {
    const Quiet = ({ claim }: any) => {
      useEffect(() => claim(false), [claim])
      return null
    }
    zones.current = { "order.details.next": [Quiet] }

    renderStep(makeOrder())

    expect(screen.getByText("orders.nextStep.prepare.title")).toBeTruthy()
  })

  it("shows an order on its way with a way to mark it delivered", () => {
    renderStep(shipped())

    expect(screen.getByText("orders.nextStep.shipped.title")).toBeTruthy()
    expect(
      screen.getByRole("button", { name: "orders.nextStep.shipped.action" })
    ).toBeTruthy()
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  it("shows nothing once everything was delivered", () => {
    const order = shipped({
      fulfillment_status: "delivered",
      items: [
        orderItem("item_mug", {
          detail: {
            fulfilled_quantity: 2,
            shipped_quantity: 2,
            delivered_quantity: 2,
          },
        }),
      ],
      fulfillments: [
        fulfillment("ful_1", {
          shipped_at: "2026-11-21T10:00:00.000Z",
          delivered_at: "2026-11-22T15:40:00.000Z",
        }),
      ],
    })

    const { container } = renderStep(order)

    expect(container.textContent).toBe("")
  })

  it("shows nothing on a canceled order", () => {
    const { container } = renderStep(
      makeOrder({ status: "canceled", canceled_at: "2026-11-21T10:00:00.000Z" })
    )

    expect(container.textContent).toBe("")
  })

  it("asks nothing of a return closed as canceled, whose parcel was sent and lost", () => {
    returns.current = [
      {
        id: "ret_1",
        status: "canceled",
        canceled_at: "2026-12-24T10:00:00.000Z",
        items: [{ item_id: "item_mug", quantity: 1, received_quantity: 0 }],
        fulfillments: [
          { shipped_at: "2026-12-20T10:00:00.000Z", canceled_at: null },
        ],
      },
    ]
    renderStep(makeOrder())

    expect(screen.queryByText("orders.nextStep.receive.title")).toBeNull()
    expect(screen.getByText("orders.nextStep.prepare.title")).toBeTruthy()
  })

  describe("with a plugin's return and exchange cards", () => {
    const cards = { reversals: <div data-testid="reversals" /> }

    it("leaves receiving to them, and keeps the order's other steps", () => {
      returns.current = [{ id: "return_1", canceled_at: null }]
      renderStep(makeOrder(), undefined, cards)

      expect(screen.getByTestId("reversals")).toBeTruthy()
      expect(screen.queryByText("orders.nextStep.receive.title")).toBeNull()
      expect(screen.getByText("orders.nextStep.prepare.title")).toBeTruthy()
    })

    it("still receives a claim's return itself", () => {
      returns.current = [
        { id: "return_1", canceled_at: null },
        { id: "return_2", canceled_at: null, claim_id: "claim_1" },
      ]
      renderStep(shipped(), undefined, cards)

      expect(
        screen
          .getByRole("link", { name: "orders.returns.receive.action" })
          .getAttribute("href")
      ).toBe("/orders/order_1/returns/return_2/receive")
    })

    it("keeps the way out of a change left half made", () => {
      renderStep(
        makeOrder(),
        {
          id: "order_1",
          order_change: { id: "ordch_1", change_type: "return_request", status: "pending" },
        },
        cards
      )

      expect(screen.getByTestId("reversals")).toBeTruthy()
      expect(screen.getByTestId("active-return")).toBeTruthy()
    })
  })

  it("puts an open return, exchange, claim or edit first", () => {
    renderStep(makeOrder(), {
      id: "order_1",
      order_change: {
        id: "ordch_1",
        change_type: "return_request",
        status: "requested",
        return_id: "ret_1",
      },
    })

    expect(screen.getByTestId("active-return")).toBeTruthy()
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  it("asks to receive a return that is on its way back", () => {
    returns.current = [{ id: "ret_1", canceled_at: null }]

    renderStep(shipped())

    const action = screen.getByRole("link", {
      name: "orders.returns.receive.action",
    })
    expect(action.getAttribute("href")).toBe(
      "/orders/order_1/returns/ret_1/receive"
    )
    expect(screen.queryByText("orders.nextStep.shipped.title")).toBeNull()
  })

  it("keeps the payment and returns in reach while a plugin part holds the slot, but not preparing", () => {
    const Request = ({ claim }: any) => {
      useEffect(() => claim(true), [claim])
      return <div data-testid="customer-request" />
    }
    zones.current = { "order.details.next": [Request] }
    returns.current = [{ id: "ret_1", canceled_at: null }]

    renderStep(
      makeOrder({
        summary: { pending_difference: 2833 },
        payment_collections: [
          { id: "paycol_1", status: "not_paid", amount: 2833, captured_amount: 0, currency_code: "uyu", payments: [] },
        ],
      })
    )

    expect(screen.getByTestId("customer-request")).toBeTruthy()
    expect(screen.getByText("orders.nextStep.unpaid.title")).toBeTruthy()
    expect(screen.getByText("orders.nextStep.receive.title")).toBeTruthy()
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  it("offers every return to receive when several are on their way back", () => {
    returns.current = [
      { id: "ret_1", canceled_at: null },
      { id: "ret_2", canceled_at: null, exchange_id: "exc_1" },
    ]

    renderStep(shipped())

    expect(screen.queryByRole("link", { name: "orders.returns.receive.action" })).toBeNull()
    expect(screen.getByRole("button", { name: "orders.returns.receive.action" })).toBeTruthy()
  })

  describe("a return that came in part", () => {
    const part = { id: "ret_1", canceled_at: null, status: "partially_received" }
    const closeButton = () =>
      screen.getByRole("button", { name: "orders.returns.close.action" })

    it("offers to receive the rest, or to close it", async () => {
      returns.current = [part]
      renderStep(shipped())

      expect(screen.getByText("orders.nextStep.receive.partTitle")).toBeTruthy()
      expect(
        screen
          .getByRole("link", { name: "orders.returns.receive.action" })
          .getAttribute("href")
      ).toBe("/orders/order_1/returns/ret_1/receive")

      fireEvent.click(closeButton())

      await waitFor(() =>
        expect(closeReturn).toHaveBeenCalledWith({ id: "ret_1" })
      )
      await waitFor(() =>
        expect(success).toHaveBeenCalledWith("orders.returns.close.success")
      )
    })

    it("closes nothing when the merchant says no, and says why it couldn't", async () => {
      const error = vi.spyOn(toast, "error")
      returns.current = [part]
      renderStep(shipped())

      prompt.mockResolvedValueOnce(false)
      fireEvent.click(closeButton())
      await act(async () => {})
      expect(closeReturn).not.toHaveBeenCalled()

      closeReturn.mockRejectedValueOnce(new Error("already closed"))
      fireEvent.click(closeButton())
      await waitFor(() => expect(error).toHaveBeenCalledWith("already closed"))
      expect(success).not.toHaveBeenCalled()
    })

    it("closes once when the button is pressed twice", async () => {
      let answer: (value: unknown) => void = () => {}
      closeReturn.mockReturnValue(new Promise((resolve) => (answer = resolve)))
      returns.current = [part]
      renderStep(shipped())

      fireEvent.click(closeButton())
      fireEvent.click(closeButton())
      await act(async () => {})
      answer({})

      await waitFor(() => expect(success).toHaveBeenCalled())
      expect(closeReturn).toHaveBeenCalledTimes(1)
    })

    it("can't be closed before something arrives", () => {
      returns.current = [{ ...part, status: "requested" }]
      renderStep(shipped())

      expect(
        screen.queryByRole("button", { name: "orders.returns.close.action" })
      ).toBeNull()
    })

    it("is core's to receive and close when it is a claim's, beside a plugin's cards", () => {
      returns.current = [part, { ...part, id: "ret_2", claim_id: "claim_1" }]
      renderStep(shipped(), undefined, { reversals: <div /> })

      expect(
        screen
          .getByRole("link", { name: "orders.returns.receive.action" })
          .getAttribute("href")
      ).toBe("/orders/order_1/returns/ret_2/receive")
      expect(closeButton()).toBeTruthy()
    })

    it("is closed from the menu when there are several", async () => {
      returns.current = [part, { id: "ret_2", canceled_at: null }]
      renderStep(shipped())

      await userEvent.click(
        screen.getByRole("button", { name: "orders.returns.receive.action" })
      )
      const entries = screen.getAllByRole("menuitem", {
        name: "orders.returns.close.actionOf",
      })
      expect(entries).toHaveLength(1)
      await userEvent.click(entries[0])

      await waitFor(() =>
        expect(closeReturn).toHaveBeenCalledWith({ id: "ret_1" })
      )
    })
  })

  it("offers to prepare items that don't ship when nothing else is left", () => {
    renderStep(
      makeOrder({
        items: [orderItem("item_ebook", { requires_shipping: false, quantity: 1 })],
      })
    )

    const action = screen.getByRole("link", { name: "orders.nextStep.prepare.action" })
    expect(action.getAttribute("href")).toBe(
      "/orders/order_1/fulfillment?requires_shipping=false"
    )
  })

  it("asks for the payment when the order still owes it", () => {
    const order = makeOrder({
      payment_status: "not_paid",
      summary: { pending_difference: 2833 },
      payment_collections: [
        {
          id: "paycol_1",
          status: "not_paid",
          amount: 2833,
          currency_code: "uyu",
          payments: [],
        },
      ],
    })

    renderStep(order)

    expect(screen.getByText("orders.nextStep.unpaid.title")).toBeTruthy()
    // No payment link: the store has no page for it yet.
    expect(
      screen.getAllByRole("button").map((button) => button.textContent)
    ).toEqual(["orders.payment.markAsPaid"])
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  it.each([
    ["its payment collection's", [{ id: "paycol_1", status: "not_paid", amount: 1290 }], 1500],
    ["what is pending, with no payment collection", [], 1290],
  ])(
    "sends the amount the merchant confirms: %s",
    async (_, payment_collections, pending_difference) => {
      renderStep(
        makeOrder({
          payment_status: "not_paid",
          summary: { pending_difference },
          payment_collections,
        })
      )

      fireEvent.click(
        screen.getByRole("button", { name: "orders.payment.markAsPaid" })
      )

      await waitFor(() => expect(markOrderAsPaid).toHaveBeenCalledTimes(1))
      expect(markOrderAsPaid.mock.calls[0][0]).toBe(1290)
      expect(markCollectionAsPaid).not.toHaveBeenCalled()
    }
  )

  it.each([
    ["changed: it says the new one", { changedTo: 13980 }, 1, 0],
    ["is the one confirmed: it was recorded", { payment_collection: {} }, 0, 1],
    ["was paid by somebody else: the page shows it", null, 0, 0],
  ])("when the amount %s", async (_, answer, warnings, successes) => {
    markOrderAsPaid.mockImplementation(async (_amount, { onSuccess }) =>
      onSuccess(answer)
    )
    renderStep(
      makeOrder({
        payment_status: "not_paid",
        summary: { pending_difference: 6990 },
        payment_collections: [],
      })
    )

    fireEvent.click(
      screen.getByRole("button", { name: "orders.payment.markAsPaid" })
    )

    await waitFor(() => expect(markOrderAsPaid).toHaveBeenCalledTimes(1))
    expect(warning).toHaveBeenCalledTimes(warnings)
    expect(success).toHaveBeenCalledTimes(successes)
    if (warnings) {
      expect(warning.mock.calls[0][0]).toMatch(/^The amount is .*13[.,]980/)
    }
  })

  it("asks for it too once a card form was opened for it, or its card was refused", () => {
    renderStep(
      makeOrder({
        payment_status: "awaiting",
        summary: { pending_difference: 2833 },
        payment_collections: [
          { id: "paycol_1", status: "awaiting", amount: 2833, payments: [] },
        ],
      })
    )

    expect(screen.getByText("orders.nextStep.unpaid.title")).toBeTruthy()
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  describe("with a plugin's part for the payment owed", () => {
    const owing = () =>
      makeOrder({
        payment_status: "not_paid",
        summary: { pending_difference: 2833 },
        payment_collections: [
          { id: "paycol_1", status: "not_paid", amount: 2833, payments: [] },
        ],
      })
    afterEach(() => {
      zones.current = {}
    })

    it("draws it in place of its own, with what is owed and how to mark it as paid", async () => {
      zones.current = {
        "order.unpaid": [
          ({ owed, markAsPaid }: any) => (
            <button onClick={() => markAsPaid("The link stops working.")}>
              part {owed}
            </button>
          ),
        ],
      }
      renderStep(owing())

      expect(screen.queryByText("orders.nextStep.unpaid.title")).toBeNull()
      fireEvent.click(screen.getByRole("button", { name: "part 2833" }))
      await waitFor(() => expect(markOrderAsPaid).toHaveBeenCalledTimes(1))
      expect(prompt.mock.calls[0][0].description).toBe(
        "orders.payment.markAsPaidPayment The link stops working."
      )
    })

    it("lets it show core's own", () => {
      zones.current = { "order.unpaid": [({ children }: any) => children] }
      renderStep(owing())

      expect(screen.getByText("orders.nextStep.unpaid.title")).toBeTruthy()
    })

    it("shows core's own when it breaks", () => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      zones.current = {
        "order.unpaid": [
          () => {
            throw new Error("broken")
          },
        ],
      }
      renderStep(owing())

      expect(screen.getByText("orders.nextStep.unpaid.title")).toBeTruthy()
    })
  })

  describe("an order that owes, with an edit left open", () => {
    const owing = () =>
      makeOrder({
        payment_status: "not_paid",
        summary: { pending_difference: 1290 },
        payment_collections: [
          { id: "paycol_1", status: "not_paid", amount: 1290 },
        ],
      })
    const change = (over: Record<string, unknown> = {}) => ({
      id: "order_1",
      order_change: {
        id: "ordch_empty",
        change_type: "edit",
        status: "pending",
        ...over,
      },
    })

    it("can be marked as paid when the edit has no changes, and still shows the edit", () => {
      renderStep(owing(), change())

      expect(
        screen.getByRole("button", { name: "orders.payment.markAsPaid" })
      ).toBeTruthy()
      expect(screen.getByTestId("active-edit")).toBeTruthy()
    })

    it("waits for an edit that has changes, or whose changes it doesn't know yet", () => {
      renderStep(owing(), change({ id: "ordch_1" }))

      expect(
        screen.queryByRole("button", { name: "orders.payment.markAsPaid" })
      ).toBeNull()
      expect(screen.getByTestId("active-edit")).toBeTruthy()
    })

    it("shows only the edit when nothing is owed", () => {
      renderStep(makeOrder(), change())

      expect(screen.getByTestId("active-edit")).toBeTruthy()
      expect(screen.queryByText("orders.nextStep.unpaid.title")).toBeNull()
      expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
    })
  })

  describe("an order that owes and has no payment collection", () => {
    const owing = (over: Record<string, unknown> = {}) =>
      makeOrder({
        payment_status: "not_paid",
        summary: { pending_difference: 1290 },
        payment_collections: [],
        ...over,
      })
    const markButton = () =>
      screen.queryByRole("button", { name: "orders.payment.markAsPaid" })

    it("offers to mark it as paid, with no payment link to copy", () => {
      renderStep(owing())

      expect(screen.getByText("orders.nextStep.unpaid.title")).toBeTruthy()
      expect(markButton()).toBeTruthy()
      expect(
        screen.queryByRole("button", { name: /CopyPaymentLink/ })
      ).toBeNull()
    })

    it("records one payment when the button is pressed twice", async () => {
      let answer: (confirmed: boolean) => void = () => {}
      prompt.mockImplementation(
        () => new Promise((resolve) => (answer = resolve))
      )
      let finish: (value: unknown) => void = () => {}
      markOrderAsPaid.mockImplementation(
        () => new Promise((resolve) => (finish = resolve))
      )
      renderStep(owing())

      fireEvent.click(markButton()!)
      fireEvent.click(markButton()!)
      expect(prompt).toHaveBeenCalledTimes(1)

      await act(async () => answer(true))
      fireEvent.click(markButton()!)
      await act(async () => finish({}))

      expect(prompt).toHaveBeenCalledTimes(1)
      expect(markOrderAsPaid).toHaveBeenCalledTimes(1)
      expect(markCollectionAsPaid).not.toHaveBeenCalled()
    })

    it("can be pressed again after the merchant said no", async () => {
      prompt.mockResolvedValueOnce(false)
      renderStep(owing())

      await act(async () => {
        fireEvent.click(markButton()!)
      })
      expect(markOrderAsPaid).not.toHaveBeenCalled()

      fireEvent.click(markButton()!)
      await waitFor(() => expect(markOrderAsPaid).toHaveBeenCalledTimes(1))
    })

    it.each([
      ["nothing is owed", { summary: { pending_difference: 0 } }],
      [
        "a payment is authorized",
        { payment_collections: [{ id: "paycol_1", status: "authorized" }] },
      ],
      [
        "a payment was made and given back",
        { payment_collections: [{ id: "paycol_1", status: "completed" }] },
      ],
      ["it is canceled", { status: "canceled" }],
    ])("doesn't offer it when %s", (_, over) => {
      renderStep(owing(over))

      expect(markButton()).toBeNull()
    })
  })
})

// Pagly: what is left to prepare, said once for the whole admin.
describe("what is left to prepare", () => {
  const card = orderItem("item_card", {
    title: "Tarjeta de regalo",
    product_title: "Tarjeta de regalo",
    is_giftcard: true,
    requires_shipping: false,
    quantity: 1,
  })

  it("is never a gift card: it issues itself", () => {
    renderStep(makeOrder({ items: [card], fulfillment_status: "delivered" }))
    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
  })

  it("counts only the products beside it", () => {
    renderStep(makeOrder({ items: [orderItem("item_mug"), card] }))
    expect(screen.getByText("2 · UES a domicilio")).toBeTruthy()
  })

  it("asks to cancel an order whose money all went back, before preparing it", async () => {
    const refunded = {
      payment_status: "refunded",
      payment_collections: [
        {
          id: "paycol_1",
          status: "completed",
          captured_amount: 2833,
          refunded_amount: 2833,
        },
      ],
    }
    renderStep(makeOrder(refunded))

    expect(screen.queryByText("orders.nextStep.prepare.title")).toBeNull()
    expect(screen.getByText("orders.nextStep.refunded.title")).toBeTruthy()
    // It can still be sent, by somebody who knows.
    expect(
      screen
        .getByRole("link", { name: "orders.nextStep.refunded.prepare" })
        .getAttribute("href")
    ).toBe("/orders/order_1/fulfillment?requires_shipping=true")
    fireEvent.click(
      screen.getByRole("button", { name: "orders.actions.cancelOrder" })
    )
    expect(cancelIt).toHaveBeenCalledTimes(1)
  })
})
