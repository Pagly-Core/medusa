// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  fulfillment,
  makeOrder,
  orderItem,
  payment,
} from "../../../__fixtures__/order"
import { OrderGeneralSection } from "../../order-general-section/order-general-section"

/**
 * Pagly: testers couldn't find an order's actions, "Refund" among them: they
 * were in three "…" menus, one of them at the end of the page. Reembolsar and
 * Devolver o cambiar are buttons at the top now, the rare ones are in "Más
 * acciones" by their whole name, and one that can't be done yet says why.
 */

const zones = vi.hoisted(() => ({ current: {} as Record<string, any[]> }))
const read = vi.hoisted(() => ({
  preview: undefined as any,
  claims: [] as any[],
  owed: undefined as { now: number; coming: number } | undefined,
  gives: undefined as any,
  hangs: false,
}))
const cancelOrder = vi.hoisted(() => vi.fn())

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "es", dir: () => "ltr" },
  }),
}))
vi.mock("../../../../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) => zones.current[zone] ?? [],
  }),
}))
vi.mock("../../../../../../lib/client", () => ({
  sdk: { client: { fetch: async () => read.hangs ? new Promise(() => {}) : { money: { owed: read.owed, cancel: read.gives } } } },
}))
vi.mock("../../../../../../hooks/api/orders", () => ({
  useCancelOrder: () => ({ mutateAsync: cancelOrder }),
  useOrderPreview: () => ({ order: read.preview }),
  useOrders: () => ({ orders: [{ id: "order_other" }] }),
}))
vi.mock("../../../../../../hooks/api/claims", () => ({
  useClaims: () => ({ claims: read.claims }),
}))
vi.mock("../../../../../../hooks/use-date", () => ({
  useDate: () => ({ getFullDate: () => "" }),
}))

const Where = () => {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

const show = (order: any) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/orders/order_1"]}>
        <TooltipProvider>
          <OrderGeneralSection order={order} />
          <Where />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )
  return userEvent.setup()
}

const REFUND = "orders.payment.refundAction"
const RETURN = "orders.reversal.create"
const MORE = "orders.actions.more"
const CANCEL = "orders.actions.cancelOrder"

const sent = (over: Record<string, unknown> = {}) =>
  makeOrder({
    items: [orderItem("item_mug", { detail: { shipped_quantity: 2 } })],
    ...over,
  })
const paidWith = (...payments: any[]) => ({
  payment_collections: [{ id: "paycol_1", status: "completed", payments }],
})
const where = () => screen.getByTestId("where").textContent
const menuItem = (name: string) =>
  screen.getByRole("menuitem", { name: new RegExp(name.replace(/\./g, "\\.")) })
const isOff = (el: HTMLElement) => el.getAttribute("aria-disabled") === "true"

beforeEach(() => {
  zones.current = { "order.reversal": [() => null] }
  Object.assign(read, { preview: undefined, claims: [], owed: undefined, gives: undefined, hangs: false })
  cancelOrder.mockReset()
})
afterEach(cleanup)

describe("Reembolsar, at the top of the order", () => {
  it("opens the refund of its only payment", () => {
    show(sent())
    expect(
      screen.getByRole("link", { name: REFUND }).getAttribute("href")
    ).toBe("/orders/order_1/refund?paymentId=pay_1")
  })

  it("leaves the choice to the panel when several can be refunded", () => {
    show(sent(paidWith(payment(), payment({ id: "pay_2" }))))
    expect(
      screen.getByRole("link", { name: REFUND }).getAttribute("href")
    ).toBe("/orders/order_1/refund")
  })

  it("goes to the one left when the other was refunded", () => {
    show(
      sent(
        paidWith(
          payment({ refunds: [{ id: "ref_1", amount: 2833 }] }),
          payment({ id: "pay_2" })
        )
      )
    )
    expect(
      screen.getByRole("link", { name: REFUND }).getAttribute("href")
    ).toBe("/orders/order_1/refund?paymentId=pay_2")
  })

  it.each([
    [
      "nothing was charged",
      paidWith(payment({ captured_at: null })),
      "nothingPaid",
    ],
    ["there is no payment", { payment_collections: [] }, "nothingPaid"],
    [
      "it all went back",
      paidWith(payment({ refunds: [{ id: "ref_1", amount: 2833 }] })),
      "allRefunded",
    ],
  ])("when %s it stays, and pressing it says why", async (_, over, why) => {
    const user = show(sent(over))
    expect(screen.queryByRole("link", { name: REFUND })).toBeNull()
    const button = screen.getByRole("button", { name: REFUND })
    expect(isOff(button)).toBe(true)
    expect((button as HTMLButtonElement).disabled).toBe(false)

    await user.click(button)

    expect(await screen.findByText(`orders.actions.off.${why}`)).toBeTruthy()
    // Heard too: it is what the pop-up is about.
    const about = screen.getByRole("dialog").getAttribute("aria-describedby")!
    expect(document.getElementById(about)?.textContent).toContain(
      `orders.actions.off.${why}`
    )
    expect(where()).toBe("/orders/order_1")
  })
})

describe("Devolver o cambiar, at the top of the order", () => {
  it("opens the plugin's screen", () => {
    show(sent())
    expect(
      screen.getByRole("link", { name: RETURN }).getAttribute("href")
    ).toBe("/orders/order_1/reversal")
  })

  it("before anything was sent says so, and offers what can be done", async () => {
    const user = show(makeOrder())
    await user.click(screen.getByRole("button", { name: RETURN }))

    const why = within(await screen.findByRole("dialog"))
    expect(why.getByText("orders.reversal.nothingSent")).toBeTruthy()
    expect(why.getByText("orders.actions.instead.refundOrCancel")).toBeTruthy()
    expect(why.getByRole("button", { name: CANCEL })).toBeTruthy()

    await user.click(why.getByRole("link", { name: REFUND }))
    expect(where()).toBe("/orders/order_1/refund?paymentId=pay_1")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("doesn't offer to cancel an order that is prepared: the server refuses it", async () => {
    const user = show(makeOrder({ fulfillments: [fulfillment("ful_1")] }))
    await user.click(screen.getByRole("button", { name: RETURN }))

    const why = within(await screen.findByRole("dialog"))
    expect(why.getByText("orders.actions.instead.refund")).toBeTruthy()
    expect(why.queryByRole("button", { name: CANCEL })).toBeNull()
  })

  it("doesn't offer a refund of what nobody paid", async () => {
    const user = show(makeOrder({ payment_collections: [] }))
    await user.click(screen.getByRole("button", { name: RETURN }))

    const why = within(await screen.findByRole("dialog"))
    expect(why.getByText("orders.actions.instead.cancel")).toBeTruthy()
    expect(why.queryByRole("link", { name: REFUND })).toBeNull()
  })

  it("says when there is nothing left to return, and offers nothing else", async () => {
    const user = show(
      sent({
        items: [
          orderItem("item_mug", {
            detail: { shipped_quantity: 2, return_received_quantity: 2 },
          }),
        ],
      })
    )
    await user.click(screen.getByRole("button", { name: RETURN }))

    const why = within(await screen.findByRole("dialog"))
    expect(why.getByText("orders.reversal.nothingLeft")).toBeTruthy()
    expect(why.queryByText(/orders\.actions\.instead/)).toBeNull()
    expect(why.queryByRole("link")).toBeNull()
  })

  it("is core's own return while no plugin draws one", () => {
    zones.current = {}
    show(sent())
    expect(
      screen
        .getByRole("link", { name: "orders.returns.create" })
        .getAttribute("href")
    ).toBe("/orders/order_1/returns")
  })
})

describe("with a change half made, which the server lets nobody refund over", () => {
  const open = (change_type: string) => ({
    order_change: { id: "ordch_1", change_type, status: "pending" },
  })

  it.each([
    ["edit", "edit"],
    ["return", "return"],
    ["return_request", "return"],
    ["exchange", "exchange"],
    ["claim", "claim"],
    ["transfer", "transfer"],
    ["update_order", "other"],
  ])("Reembolsar says there is one: %s", async (type, said) => {
    read.preview = open(type)
    const user = show(sent())
    await user.click(screen.getByRole("button", { name: REFUND }))
    expect(
      await screen.findByText(`orders.actions.off.open.${said}`)
    ).toBeTruthy()
  })

  it("nor is it offered in place of the return", async () => {
    read.preview = open("edit")
    const user = show(makeOrder())
    await user.click(screen.getByRole("button", { name: RETURN }))
    const why = within(await screen.findByRole("dialog"))
    expect(why.getByText("orders.reversal.nothingSent")).toBeTruthy()
    expect(why.queryByRole("link")).toBeNull()
    expect(why.queryByRole("button")).toBeNull()
  })

  it("what the order owes can still be given back", () => {
    read.preview = open("edit")
    show(sent({ summary: { pending_difference: -500 } }))
    expect(screen.getByRole("link", { name: REFUND })).toBeTruthy()
  })

  it("saldo waits for it, when no payment can take the money back", async () => {
    read.preview = open("edit")
    const user = show(
      sent({ payment_collections: [], summary: { pending_difference: -500 } })
    )
    await user.click(screen.getByRole("button", { name: REFUND }))
    expect(await screen.findByText("orders.actions.off.open.edit")).toBeTruthy()
  })

  it.each([
    ["return_request", true],
    ["return_receive", false],
  ])("core's own return opens over a %s: %s", (change_type, opens) => {
    zones.current = {}
    read.preview = {
      order_change: { ...open(change_type).order_change, return_id: "ret_1" },
    }
    show(sent())
    const name = "orders.returns.create"
    expect(!!screen.queryByRole("link", { name })).toBe(opens)
    expect(!!screen.queryByRole("button", { name })).toBe(!opens)
  })

  it("core's own return and exchange wait for it too", async () => {
    zones.current = {}
    read.preview = open("transfer")
    const user = show(sent())
    expect(
      isOff(screen.getByRole("button", { name: "orders.returns.create" }))
    ).toBe(true)
    await user.click(screen.getByRole("button", { name: MORE }))
    expect(isOff(menuItem("orders.exchanges.create"))).toBe(true)
    expect(isOff(menuItem("orders.claims.create"))).toBe(true)
  })
})

describe("an order that owes money no payment can take back", () => {
  it.each([
    ["paid with saldo", { payment_collections: [] }],
    [
      "all refunded already",
      paidWith(payment({ refunds: [{ id: "ref_1", amount: 2833 }] })),
    ],
    [
      "canceled, paid with saldo",
      { payment_collections: [], status: "canceled" },
    ],
  ])("%s: opens the panel, as the button in Productos does", (_, over) => {
    show(sent({ ...over, summary: { pending_difference: -500 } }))
    expect(
      screen.getByRole("link", { name: REFUND }).getAttribute("href")
    ).toBe("/orders/order_1/refund")
  })
})

describe("Más acciones", () => {
  it("one that waits is reached with the arrows, and pressing it goes nowhere", async () => {
    read.preview = {
      order_change: { id: "ordch_1", change_type: "claim", status: "pending" },
    }
    const user = show(sent())
    screen.getByRole("button", { name: MORE }).focus()
    await user.keyboard("{Enter}")
    const edit = await screen.findByRole("menuitem", {
      name: /orders.summary.editOrder/,
    })
    await user.keyboard("{Home}")
    expect(document.activeElement).toBe(edit)
    await user.keyboard("{Enter}")
    expect(where()).toBe("/orders/order_1")
    expect(screen.getByRole("menu")).toBeTruthy()
  })

  it("has the rare ones, each by its whole name", async () => {
    const user = show(sent())
    await user.click(screen.getByRole("button", { name: MORE }))

    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual([
      "orders.summary.editOrder",
      "orders.claims.create",
      "orders.actions.transfer",
      CANCEL,
    ])
    expect(menuItem("orders.summary.editOrder").getAttribute("href")).toBe(
      "/orders/order_1/edits"
    )
    expect(menuItem("orders.claims.create").getAttribute("href")).toBe(
      "/orders/order_1/claims"
    )
    expect(menuItem("orders.actions.transfer").getAttribute("href")).toBe(
      "/orders/order_1/transfer"
    )
  })

  it("keeps core's exchange only while no plugin does it", async () => {
    zones.current = {}
    const user = show(sent())
    await user.click(screen.getByRole("button", { name: MORE }))
    expect(menuItem("orders.exchanges.create").getAttribute("href")).toBe(
      "/orders/order_1/exchanges"
    )
  })

  it("asks before canceling the order, by the action's name", async () => {
    const user = show(makeOrder())
    await user.click(screen.getByRole("button", { name: MORE }))
    await user.click(menuItem(CANCEL))

    const ask = within(await screen.findByRole("alertdialog"))
    expect(cancelOrder).not.toHaveBeenCalled()
    expect(
      ask.getByRole("button", { name: "orders.actions.goBack" })
    ).toBeTruthy()
    await user.click(ask.getByRole("button", { name: CANCEL }))
    await waitFor(() => expect(cancelOrder).toHaveBeenCalledTimes(1))
  })

  describe("says what canceling does to the money", () => {
    const asked = async (gives: any) => {
      zones.current = { ...zones.current, "order.reversals": [() => null] }
      read.gives = gives
      const user = show(makeOrder())
      await user.click(screen.getByRole("button", { name: MORE }))
      await user.click(menuItem(CANCEL))
      const ask = await screen.findByRole("alertdialog")
      const words = ask.textContent
      await user.click(
        within(ask).getByRole("button", { name: "orders.actions.goBack" })
      )
      expect(cancelOrder).not.toHaveBeenCalled()
      return words
    }
    const to = (to: string, amount: number, card = {}) => ({
      to,
      amount,
      payment_id: null,
      brand: null,
      last4: null,
      ...card,
    })

    it("each part and where it goes", async () => {
      const words = await asked({
        back: [
          to("payment", 4660, { payment_id: "pay_1", brand: "Mastercard", last4: "0091" }),
          to("gift_card", 2000),
        ],
        kept: 0,
        cards: [],
      })
      expect(words).toContain("orders.cancelGives.title")
      expect(words).toMatch(/orders\.cancelGives\.back.*part\.card.*4[.,]660.*Mastercard.*0091.*part\.gift_card.*2[.,]000/)
      expect(words).not.toContain("orders.cancelGives.kept")
    })

    it("what a gift card already spent keeps, and on which orders", async () => {
      const words = await asked({
        back: [],
        kept: 5000,
        cards: [{ orders: [{ number: "1022" }, { number: "1023" }] }],
      })
      expect(words).toContain("orders.cancelGives.nothing")
      expect(words).toMatch(/orders\.cancelGives\.keptOn.*"count":2.*#1022.*#1023.*5[.,]000/)
    })

    it("as the page last knew it, when reading it again never ends", async () => {
      zones.current = { ...zones.current, "order.reversals": [() => null] }
      read.gives = { back: [to("gift_card", 2000)], kept: 0, cards: [] }
      const user = show(makeOrder())
      await new Promise((done) => setTimeout(done, 50))
      read.hangs = true
      await user.click(screen.getByRole("button", { name: MORE }))
      vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true })
      try {
        await user.click(menuItem(CANCEL))
        expect(screen.queryByRole("alertdialog")).toBeNull()
        await vi.advanceTimersByTimeAsync(5000)
        const ask = await screen.findByRole("alertdialog")
        expect(ask.textContent).toMatch(/orders\.cancelGives\.back.*2[.,]000/)
        await user.click(
          within(ask).getByRole("button", { name: "orders.actions.goBack" })
        )
      } finally {
        vi.useRealTimers()
      }
    })

    it("nothing of it on an order nobody paid", async () => {
      expect(await asked({ back: [], kept: 0, cards: [] })).toContain(
        "orders.cancelWarning"
      )
    })
  })

  it.each([
    ["was prepared", { fulfillments: [fulfillment("ful_1")] }, "prepared"],
    [
      "was sent",
      { fulfillments: [fulfillment("ful_1", { shipped_at: "2026-11-21" })] },
      "sent",
    ],
    ["is completed", { status: "completed" }, "completed"],
  ])("says why an order that %s can't be canceled", async (_, over, why) => {
    const user = show(makeOrder(over))
    await user.click(screen.getByRole("button", { name: MORE }))

    expect(isOff(menuItem(CANCEL))).toBe(true)
    expect(menuItem(CANCEL).textContent).toContain(`orders.actions.off.${why}`)
  })

  it("can cancel one whose preparation was canceled", async () => {
    const user = show(
      makeOrder({
        fulfillments: [fulfillment("ful_1", { canceled_at: "2026-11-21" })],
      })
    )
    await user.click(screen.getByRole("button", { name: MORE }))
    expect(isOff(menuItem(CANCEL))).toBe(false)
  })

  it("with an edit half made continues it, and says why the others wait", async () => {
    read.preview = {
      order_change: { id: "ordch_1", change_type: "edit", status: "pending" },
    }
    const user = show(sent())
    await user.click(screen.getByRole("button", { name: MORE }))

    expect(isOff(menuItem("orders.summary.editOrderContinue"))).toBe(false)
    for (const name of [
      "orders.claims.create",
      "orders.actions.transfer",
      CANCEL,
    ]) {
      expect(isOff(menuItem(name)), name).toBe(true)
      expect(menuItem(name).textContent).toContain(
        "orders.actions.off.open.edit"
      )
    }
  })

  it("with a claim half made continues it, and the order can't be edited", async () => {
    read.preview = {
      order_change: {
        id: "ordch_1",
        change_type: "claim",
        claim_id: "claim_1",
        return_id: "ret_1",
        status: "pending",
      },
    }
    const user = show(sent())
    await user.click(screen.getByRole("button", { name: MORE }))

    expect(isOff(menuItem("orders.claims.manage"))).toBe(false)
    expect(menuItem("orders.summary.editOrder").textContent).toContain(
      "orders.actions.off.open.claim"
    )
  })

  it("offers no claim of units another claim left with the customer", async () => {
    read.claims = [
      { id: "claim_1", claim_items: [{ item_id: "item_mug", quantity: 2 }] },
    ]
    const user = show(sent())
    await user.click(screen.getByRole("button", { name: MORE }))
    expect(menuItem("orders.claims.create").textContent).toContain(
      "orders.reversal.nothingLeft"
    )
  })
})

describe("a canceled order", () => {
  const canceled = (over = {}) =>
    sent({ status: "canceled", canceled_at: "2026-11-21", ...over })

  it("offers nothing when it owes nothing", () => {
    show(canceled({ summary: { pending_difference: 0 } }))
    for (const name of [REFUND, RETURN, MORE]) {
      expect(screen.queryByRole("link", { name })).toBeNull()
      expect(screen.queryByRole("button", { name })).toBeNull()
    }
  })

  it("offers only the refund while it owes money", () => {
    show(canceled({ summary: { pending_difference: -500 } }))
    expect(screen.getByRole("link", { name: REFUND })).toBeTruthy()
    expect(screen.queryByRole("button", { name: MORE })).toBeNull()
    expect(screen.queryByRole("link", { name: RETURN })).toBeNull()
  })

  it("goes by what the plugin says it owes", async () => {
    zones.current["order.reversals"] = [() => null]
    read.owed = { now: 0, coming: 0 }
    show(canceled({ summary: { pending_difference: -500 } }))
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: REFUND })).toBeNull()
    )
  })
})
