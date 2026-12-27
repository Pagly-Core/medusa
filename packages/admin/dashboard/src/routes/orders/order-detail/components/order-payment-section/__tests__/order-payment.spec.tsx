// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { makeOrder, payment } from "../../../__fixtures__/order"
import {
  getRefundableAmount,
  getRefundablePayments,
} from "../../../../../../lib/payment"
import { OrderPaymentSection } from "../order-payment-section"

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))

vi.mock("react-i18next", () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => <>{i18nKey}</>,
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "es" },
  }),
}))

vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))

vi.mock("../../../../../../lib/client", () => ({ sdk: {} }))

vi.mock("../../../../../../hooks/api", () => ({
  useCapturePayment: () => ({ mutateAsync: vi.fn() }),
  useAuthorizePaymentSession: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({
    getRelativeDate: () => "",
    getFullDate: () => "20 nov 2026, 10:19",
  }),
}))

beforeEach(() => {
  zones.current = {}
})

afterEach(() => {
  cleanup()
})

const renderPayment = (order = makeOrder()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TooltipProvider>
          <OrderPaymentSection order={order} />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

describe("OrderPaymentSection as Pago", () => {
  it("is titled Pago", () => {
    renderPayment()
    expect(
      screen.getByRole("heading", { name: "orders.payment.title" })
    ).toBeTruthy()
  })

  it("names the manual payment in words, never by its provider id", () => {
    renderPayment()
    expect(screen.getByText("orders.payment.manualProvider")).toBeTruthy()
    expect(screen.queryByText(/System/)).toBeNull()
  })

  it("leaves the paid total to Productos", () => {
    renderPayment()
    expect(screen.queryByText("orders.payment.totalPaidByCustomer")).toBeNull()
  })

  it("puts plugin payment parts inside the card, with the order", () => {
    const seen: string[] = []
    const Receipts = ({ data }: any) => {
      seen.push(data.id)
      return <div data-testid="receipts" />
    }
    zones.current = { "order.details.payment": [Receipts] }

    renderPayment()

    expect(screen.getByTestId("receipts")).toBeTruthy()
    expect(seen[0]).toBe("order_1")
  })
})

describe("Reembolsar, on each payment", () => {
  const back = (amount: number) => ({
    refunds: [
      {
        id: "ref_1",
        payment_id: "pay_1",
        amount,
        created_at: "2026-11-20T13:19:00.000Z",
      },
    ],
  })
  const paid = (payments: any[], over = {}) =>
    makeOrder({
      payment_collections: [{ id: "paycol_1", status: "completed", payments }],
      ...over,
    })
  const links = () =>
    screen
      .queryAllByRole("link", { name: "orders.payment.refundAction" })
      .map((link) => link.getAttribute("href"))

  it("is a button by its name on each one that can be refunded, with no menu", () => {
    renderPayment(paid([payment(), payment({ id: "pay_2" })]))
    expect(links()).toEqual([
      "/orders/order_1/refund?paymentId=pay_1",
      "/orders/order_1/refund?paymentId=pay_2",
    ])
    expect(document.querySelector("[aria-haspopup=menu]")).toBeNull()
  })

  it("stays on one refunded in part", () => {
    renderPayment(paid([payment(back(40))]))
    expect(links()).toHaveLength(1)
  })

  it.each([
    ["all refunded", back(2833)],
    ["not charged", { captured_at: null }],
    ["canceled", { canceled_at: "2026-11-20T13:19:00.000Z" }],
  ])("isn't on one %s", (_, over) => {
    renderPayment(paid([payment(over)]))
    expect(links()).toEqual([])
  })

  it("is on a canceled order's only while it owes money", () => {
    const canceled = (pending_difference: number) =>
      paid([payment()], { status: "canceled", summary: { pending_difference } })
    renderPayment(canceled(0))
    expect(links()).toEqual([])
    cleanup()
    renderPayment(canceled(-500))
    expect(links()).toHaveLength(1)
  })
})

describe("what counts as refunded", () => {
  const refunds = (...amounts: number[]) =>
    amounts.map((amount, i) => ({
      id: `ref_${i}`,
      payment_id: "pay_1",
      amount,
      created_at: "2026-11-20T13:19:00.000Z",
    }))
  const ids = (over: Record<string, any>) =>
    getRefundablePayments(
      makeOrder({
        payment_collections: [{ id: "pc", payments: [payment(over)] }],
      })
    ).map(({ id }) => id)

  it("is all of it, though the cents don't add up in a computer", () => {
    expect(ids({ amount: 0.8, refunds: refunds(0.1, 0.7) })).toEqual([])
    expect(ids({ amount: 0.8, refunds: refunds(0.1) })).toEqual(["pay_1"])
  })

  it("leaves the rest", () => {
    expect(
      getRefundableAmount(
        payment({ amount: 100, refunds: refunds(40.1) }) as any
      )
    ).toBe(59.9)
  })
})

describe("credit lines among the payments", () => {
  const line = (reference: string, amount: number) => ({
    id: `ordcl_${reference}`,
    reference,
    reference_id: "ref_01K9ABCDEFG",
    amount,
    created_at: "2026-11-20T13:19:00.000Z",
  })
  const rows = () =>
    screen
      .queryAllByTestId("order-credit-line-refund")
      .map(({ textContent }) => textContent)

  it("says store credit only of what went to store credit, with no reference of ours", () => {
    renderPayment(makeOrder({ credit_lines: [line("refund", -150)] }))

    expect(rows()).toEqual([
      expect.stringMatching(
        /^orders\.creditLines\.kinds\.refund20 nov 2026, 10:19.*150/
      ),
    ])
    expect(document.body.textContent).not.toMatch(/BCDEFG|Refund \(/)
  })

  it("leaves out the lines of returns that moved no money", () => {
    renderPayment(
      makeOrder({
        credit_lines: [
          line("payment_collection", 500),
          line("pagly_return_taken_off", -500),
          line("pagly_return_kept", -100),
        ],
      })
    )

    expect(rows()).toEqual([])
    expect(document.body.textContent).not.toMatch(/pagly return/i)
  })

  it("shows what was given by hand", () => {
    renderPayment(
      makeOrder({ credit_lines: [line("pagly_return_by_hand", -300)] })
    )

    expect(rows()).toEqual([
      expect.stringMatching(/^orders\.creditLines\.kinds\.refundedByHand.*300/),
    ])
  })

  it("gives one it doesn't know a neutral name", () => {
    renderPayment(makeOrder({ credit_lines: [line("loyalty-points", -10)] }))

    expect(rows()).toEqual([
      expect.stringMatching(/^orders\.creditLines\.kinds\.other.*10/),
    ])
  })
})

describe("what went back, among the payments", () => {
  it("carries the same minus as in the totals", () => {
    const order = makeOrder({
      credit_lines: [
        {
          id: "ordcl_1",
          reference: "refund",
          reference_id: "ref_1",
          amount: -150,
          created_at: "2026-11-20T13:19:00.000Z",
        },
      ],
    }) as any
    const [payment] = order.payment_collections[0].payments
    payment.refunds = [
      {
        id: "ref_1",
        payment_id: payment.id,
        amount: 40,
        created_at: "2026-11-20T13:19:00.000Z",
      },
    ]
    renderPayment(order)

    expect(screen.getByText(/^−\$\s?40/)).toBeTruthy()
    expect(screen.getByText(/^−\$\s?150/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/- \$/)
  })
})

describe("a refund's reason", () => {
  it("is there whole, in a badge that grows with it", () => {
    const order = makeOrder() as any
    const [payment] = order.payment_collections[0].payments
    const label = "Ajuste de atención al cliente por la demora del envío"
    payment.refunds = [
      {
        id: "ref_1",
        payment_id: payment.id,
        amount: 40,
        created_at: "2026-11-20T13:19:00.000Z",
        refund_reason: { id: "rr_1", code: "care", label },
      },
    ]
    renderPayment(order)

    const badge = screen.getByText(label)
    expect(badge.className).toMatch(/\bh-auto\b/)
    expect(badge.className).not.toMatch(/\bh-5\b/)
    // Under the date it has the whole row on a phone, and its own column from there up.
    expect(badge.parentElement!.className).toMatch(/\bcol-span-2\b/)
    expect(badge.parentElement!.className).toMatch(/\bsm:col-span-1\b/)
  })
})

describe("the dates of the payments", () => {
  it("are in the admin's language", () => {
    renderPayment()

    expect(screen.getByText("20 nov 2026, 10:19")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/20 Nov, 2026/)
  })
})
