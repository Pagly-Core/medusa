// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { FetchError } from "@medusajs/js-sdk"
import { QueryClientProvider } from "@tanstack/react-query"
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

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}
Element.prototype.scrollIntoView ??= () => {}

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refund: vi.fn(),
  credit: vi.fn(),
  left: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  order: { current: {} as any },
  plugins: { current: [] as any[] },
  parts: { current: true },
  returns: { current: [] as any[] },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { amount?: string; count?: number }) =>
      values?.amount
        ? `${key} ${values.amount}`
        : values?.count
        ? `${key}_${values.count === 1 ? "one" : "other"}`
        : key,
    i18n: { language: "es" },
  }),
}))
vi.mock("@medusajs/ui", async (load) => ({
  ...((await load()) as object),
  toast: mocks.toast,
}))
vi.mock("../../../lib/client", () => ({
  sdk: {
    client: { fetch: mocks.fetch },
    admin: {
      order: {
        retrieve: async () => ({ order: mocks.order.current }),
        retrievePreview: async () => ({ order: mocks.order.current }),
        createCreditLine: mocks.credit,
      },
      payment: { refund: mocks.refund },
      plugin: { list: async () => ({ plugins: mocks.plugins.current }) },
      return: {
        list: async () => ({
          returns: mocks.returns.current,
          count: mocks.returns.current.length,
        }),
      },
      claim: { list: async () => ({ claims: [] }) },
      exchange: { list: async () => ({ exchanges: [] }) },
      reservation: { list: async () => ({ reservations: [] }) },
    },
  },
}))
vi.mock("../../../providers/extension-provider", () => ({
  useExtension: () => ({
    getWidgets: (zone: string) =>
      zone === "order.reversals" && mocks.parts.current ? [() => null] : [],
  }),
}))
vi.mock("../../../components/modals", async () => {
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
    useRouteModal: () => ({ handleSuccess: mocks.left }),
  }
})

import { queryClient } from "../../../lib/query-client"
import { OrderCreateRefund } from "../order-create-refund/order-create-refund"
import { OrderSummarySection } from "../order-detail/components/order-summary-section"

const PAYMENT = "pay_01JABCDEFGHIJKLMNOPQRSTUVW"
const LOYALTY = [{ name: "@medusajs/loyalty-plugin" }]

const orderOf = (pending: number) => ({
  id: "order_1",
  status: "pending",
  currency_code: "usd",
  summary: { pending_difference: pending },
  customer: { has_account: true },
  items: [],
  shipping_methods: [],
  credit_lines: [],
  payment_collections: [
    {
      status: "completed",
      payments: [
        {
          id: PAYMENT,
          amount: 2000,
          currency_code: "usd",
          provider_id: "pp_system_default",
          refunds: [],
          captures: [{ amount: 2000 }],
        },
      ],
    },
  ],
})

/** What the plugin says the order owes; an Error is a route that doesn't answer. */
const owes = (owed?: { now: number; coming: number } | Error) =>
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url !== "/admin/orders/order_1/reversals" || owed instanceof Error) {
      throw new FetchError("Not Found", "Not Found", 404)
    }
    return { reversals: [], money: { ...(owed && { owed }) } }
  })

const show = (element: JSX.Element, at = "/orders/order_1/refund") =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[at]}>
        <TooltipProvider>
          <Routes>
            <Route path="/orders/:id/*" element={element} />
          </Routes>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )

const settled = () => waitFor(() => expect(queryClient.isFetching()).toBe(0))

beforeEach(() => {
  queryClient.clear()
  queryClient.setDefaultOptions({ queries: { retry: false } })
  mocks.order.current = orderOf(-1290)
  mocks.plugins.current = LOYALTY
  mocks.parts.current = true
  mocks.returns.current = []
  for (const mock of [
    mocks.fetch,
    mocks.refund,
    mocks.credit,
    mocks.left,
    mocks.toast.success,
    mocks.toast.error,
  ]) {
    mock.mockReset()
  }
})
afterEach(cleanup)

describe("what the order's page says it owes", () => {
  const button = () => screen.queryByRole("link", { name: /refundAmount/ })
  const row = (label: string) =>
    screen.queryByText(label)?.parentElement?.textContent
  const page = async () => {
    show(<OrderSummarySection order={mocks.order.current} plugins={[]} />)
    await settled()
  }

  it("offers nothing for units still on their way, and says what they will give", async () => {
    owes({ now: 0, coming: 1290 })
    await page()

    expect(button()).toBeNull()
    expect(row("orders.summary.pending")).toBeUndefined()
    expect(row("orders.summary.coming_one")).toMatch(/1[.,]?290/)
  })

  it("offers what is owed for the units already in, apart from the ones on their way", async () => {
    mocks.order.current = orderOf(-1790)
    owes({ now: 500, coming: 1290 })
    await page()

    expect(button()?.textContent).toMatch(/500/)
    expect(row("orders.summary.pending")).toMatch(/500/)
    expect(row("orders.summary.pending")).not.toMatch(/790/)
    expect(row("orders.summary.coming_one")).toMatch(/1[.,]?290/)
  })

  it("speaks of several returns when more than one is on its way, with their sum", async () => {
    mocks.returns.current = ["ret_1", "ret_2"].map((id) => ({
      id,
      status: "requested",
      items: [],
      canceled_at: null,
    }))
    owes({ now: 0, coming: 1290 })
    await page()

    expect(row("orders.summary.coming_one")).toBeUndefined()
    expect(row("orders.summary.coming_other")).toMatch(/1[.,]?290/)
  })

  it("says nothing of returns when none is on its way", async () => {
    owes({ now: 1290, coming: 0 })
    await page()

    expect(button()?.textContent).toMatch(/1[.,]?290/)
    expect(row("orders.summary.coming_one")).toBeUndefined()
  })

  it("keeps what a customer still owes as it is", async () => {
    mocks.order.current = orderOf(300)
    owes({ now: 0, coming: 0 })
    await page()

    expect(button()).toBeNull()
    expect(row("orders.summary.pending")).toMatch(/300/)
  })

  it("never offers core's amount while the plugin hasn't answered", async () => {
    mocks.fetch.mockReturnValue(new Promise(() => {}))
    show(<OrderSummarySection order={mocks.order.current} plugins={[]} />)

    await waitFor(() =>
      expect(mocks.fetch).toHaveBeenCalledWith(
        "/admin/orders/order_1/reversals"
      )
    )
    expect(button()).toBeNull()
    expect(row("orders.summary.pending")).toBeUndefined()
  })

  it.each([
    ["the route doesn't answer", () => owes(new Error())],
    ["an older plugin doesn't say it", () => owes()],
    [
      "no plugin draws the returns",
      () => ((mocks.parts.current = false), owes({ now: 0, coming: 1290 })),
    ],
  ])("shows core's own amount when %s", async (_, given) => {
    given()
    await page()

    expect(button()?.textContent).toMatch(/1[.,]?290/)
    expect(row("orders.summary.pending")).toMatch(/1[.,]?290/)
  })
})

const EXTRA =
  "La devolución todavía no llegó. Estos $ 800 van aparte: cuando llegue, le vas a reembolsar también $ 1.290. ¿Querés reembolsarlos igual?"
const question = (confirm: string, code = "refund_is_extra", key = "extra") =>
  Object.assign(new FetchError(EXTRA, "Bad Request", 400, code), {
    body: { type: "not_allowed", code, message: EXTRA, [key]: { confirm } },
  })

describe.each([
  ["the refund form", []],
  ["the form of a store with saldo", LOYALTY],
])("%s", (_, plugins) => {
  const amount = () =>
    screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement
  const type = (value: string) =>
    fireEvent.change(amount(), { target: { value } })
  const press = (name = "actions.save") =>
    fireEvent.click(screen.getByRole("button", { name }))
  const open = async (search = `?paymentId=${PAYMENT}`) => {
    mocks.plugins.current = plugins
    show(<OrderCreateRefund />, `/orders/order_1/refund${search}`)
    await screen.findByRole("textbox", { name: "fields.amount" })
  }
  const asked = async () => {
    owes({ now: 0, coming: 1290 })
    mocks.refund.mockRejectedValueOnce(question("yes-1"))
    await open()
    type("800")
    press()
    expect((await screen.findByRole("alert")).textContent).toBe(EXTRA)
  }

  it("opens empty when nothing is owed yet and a return is on its way", async () => {
    owes({ now: 0, coming: 1290 })
    await open()

    expect(amount().value).toBe("")
    press()
    expect(
      await screen.findByText("orders.payment.refundAmountRequired")
    ).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()
  })

  it("keeps an amount typed before choosing the payment", async () => {
    owes({ now: 0, coming: 1290 })
    await open("")
    type("800")

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
    fireEvent.click(await screen.findByRole("option"))
    mocks.refund.mockResolvedValueOnce({ payment: {} })
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull())
    press()

    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
    expect(mocks.refund.mock.calls[0].slice(0, 2)).toEqual([
      PAYMENT,
      { amount: 800, note: undefined },
    ])
  })

  it("opens with what is owed now", async () => {
    owes({ now: 500, coming: 1290 })
    await open()

    await waitFor(() => expect(amount().value).toMatch(/^500/))
  })

  it("opens with core's amount when no plugin answers", async () => {
    owes(new Error())
    await open()

    await waitFor(() => expect(amount().value).toMatch(/^1[.,]?290/))
  })

  it("asks in place, keeps what was typed, and sends it with the yes on the next press", async () => {
    await asked()

    expect(mocks.refund.mock.calls[0]).toEqual([
      PAYMENT,
      { amount: 800, note: undefined },
      undefined,
      undefined,
    ])
    expect(amount().value).toMatch(/^800/)
    expect(mocks.toast.error).not.toHaveBeenCalled()
    expect(mocks.left).not.toHaveBeenCalled()

    mocks.refund.mockResolvedValueOnce({ payment: {} })
    press("orders.payment.refundAnyway")

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    expect(mocks.refund.mock.calls[1]).toEqual([
      PAYMENT,
      { amount: 800, note: undefined },
      undefined,
      { "x-pagly-extra-refund": "yes-1" },
    ])
  })

  it("forgets the yes when the amount changes", async () => {
    await asked()

    type("900")
    expect(screen.queryByRole("alert")).toBeNull()
    mocks.refund.mockResolvedValueOnce({ payment: {} })
    press()

    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(2))
    expect(mocks.refund.mock.calls[1][3]).toBeUndefined()
  })

  it("asks again when the figures changed, with the new yes", async () => {
    await asked()

    mocks.refund.mockRejectedValueOnce(question("yes-2"))
    press("orders.payment.refundAnyway")
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(2))
    mocks.refund.mockResolvedValueOnce({ payment: {} })
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "orders.payment.refundAnyway" })
          .hasAttribute("disabled")
      ).toBe(false)
    )
    press("orders.payment.refundAnyway")

    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(3))
    expect(mocks.refund.mock.calls[2][3]).toEqual({
      "x-pagly-extra-refund": "yes-2",
    })
  })

  it("asks the same way when something was refunded meanwhile", async () => {
    owes({ now: 0, coming: 0 })
    mocks.refund.mockRejectedValueOnce(
      question("yes-3", "order_changed", "given")
    )
    await open()
    type("800")
    press()

    expect((await screen.findByRole("alert")).textContent).toBe(EXTRA)
  })

  it.each([
    [
      "another refusal",
      () =>
        new FetchError("No se puede", "Bad Request", 400, "refund_too_high"),
    ],
    [
      "the question of an older plugin, with nothing to say yes with",
      () =>
        new FetchError("No se puede", "Bad Request", 400, "refund_is_extra"),
    ],
  ])("says %s as it always did", async (_name, error) => {
    owes({ now: 0, coming: 1290 })
    mocks.refund.mockRejectedValueOnce(error())
    await open()
    type("800")
    press()

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith("No se puede")
    )
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("drops the question after another refusal", async () => {
    await asked()

    mocks.refund.mockRejectedValueOnce(
      new FetchError("No se puede", "Bad Request", 400, "order_busy")
    )
    press("orders.payment.refundAnyway")

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith("No se puede")
    )
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  })
})

describe("saldo in place of money", () => {
  const open = async (owed: { now: number; coming: number }) => {
    owes(owed)
    show(<OrderCreateRefund />, `/orders/order_1/refund?paymentId=${PAYMENT}`)
    await screen.findByRole("textbox", { name: "fields.amount" })
    fireEvent.click(screen.getByRole("radio", { name: /creditLine$/ }))
  }
  const amount = () =>
    screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement

  it("can be given while a return is on its way, asks first, and goes with its own yes", async () => {
    await open({ now: 0, coming: 1290 })
    await waitFor(() => expect(amount().value).toBe(""))
    fireEvent.change(amount(), { target: { value: "800" } })
    mocks.credit.mockRejectedValueOnce(question("yes-saldo"))
    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

    expect((await screen.findByRole("alert")).textContent).toBe(EXTRA)
    expect(mocks.credit.mock.calls[0]).toEqual([
      "order_1",
      { amount: -800, reference: "refund", reference_id: "order_1" },
      undefined,
      undefined,
    ])
    mocks.credit.mockResolvedValueOnce({ order: {} })
    fireEvent.click(
      screen.getByRole("button", { name: "orders.creditLines.giveAnyway" })
    )

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    expect(mocks.credit.mock.calls[1][3]).toEqual({
      "x-pagly-extra-refund": "yes-saldo",
    })
  })

  it("starts with what is owed now", async () => {
    await open({ now: 500, coming: 1290 })

    await waitFor(() => expect(amount().value).toMatch(/^500/))
  })

  it("doesn't take the yes given for money", async () => {
    owes({ now: 0, coming: 1290 })
    show(<OrderCreateRefund />, `/orders/order_1/refund?paymentId=${PAYMENT}`)
    await screen.findByRole("textbox", { name: "fields.amount" })
    fireEvent.change(amount(), { target: { value: "800" } })
    mocks.refund.mockRejectedValueOnce(question("yes-1"))
    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))
    await screen.findByRole("alert")

    fireEvent.click(screen.getByRole("radio", { name: /creditLine$/ }))
    expect(screen.queryByRole("alert")).toBeNull()
    fireEvent.change(amount(), { target: { value: "800" } })
    mocks.credit.mockResolvedValueOnce({ order: {} })
    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

    await waitFor(() => expect(mocks.credit).toHaveBeenCalledTimes(1))
    expect(mocks.credit.mock.calls[0][3]).toBeUndefined()
  })

  it("isn't offered when nothing is owed and nothing is on its way", async () => {
    owes({ now: 0, coming: 0 })
    show(<OrderCreateRefund />, `/orders/order_1/refund?paymentId=${PAYMENT}`)
    await screen.findByRole("textbox", { name: "fields.amount" })

    expect(
      screen
        .getByRole("radio", { name: /creditLine$/ })
        .hasAttribute("disabled")
    ).toBe(true)
  })
})
