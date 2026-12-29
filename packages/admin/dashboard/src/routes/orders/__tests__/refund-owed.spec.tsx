// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { FetchError } from "@medusajs/js-sdk"
import { QueryClientProvider } from "@tanstack/react-query"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import {
  createMemoryRouter,
  RouterProvider,
  useNavigate,
} from "react-router-dom"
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
  changes: vi.fn(),
  left: vi.fn(),
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
  order: { current: {} as any },
  other: { current: undefined as any },
  plugins: { current: [] as any[] },
  parts: { current: true },
  returns: { current: [] as any[] },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (
      key: string,
      values?: {
        amount?: string
        count?: number
        order?: string
        left?: string
      }
    ) =>
      values?.amount || values?.order
        ? [key, values.amount ?? values.order, values.left]
            .filter(Boolean)
            .join(" ")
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
        retrieve: async (id: string) => ({
          order: id === "order_2" ? mocks.other.current : mocks.order.current,
        }),
        retrievePreview: async () => ({ order: mocks.order.current }),
        createCreditLine: mocks.credit,
        listChanges: mocks.changes,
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

/** A refund goes with a key of its own, so sent again it is the same one. */
const KEY = expect.stringMatching(/^[0-9a-f]{32}$/)
const PAYMENT = "pay_01JABCDEFGHIJKLMNOPQRSTUVW"
const LOYALTY = [{ name: "@medusajs/loyalty-plugin" }]

const orderOf = (pending: number) => ({
  id: "order_1",
  display_id: 1042,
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
          provider_id: "pp_system_default", captured_at: "2026-11-20T13:19:00.000Z",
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

let router: ReturnType<typeof createMemoryRouter>
const show = (element: JSX.Element, at = "/orders/order_1/refund") => {
  router = createMemoryRouter(
    [
      // The order's page, which a form is left for: it reads the order again first.
      {
        path: "/orders/:id",
        loader: () => new Promise(() => {}),
        element: null,
      },
      { path: "/orders/:id/*", element },
      { path: "/orders", element: null },
    ],
    { basename: "/app", initialEntries: [`/app${at}`] }
  )

  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  )
}

/** How a form is closed: it is gone, or on its way out while the order's page is read. */
const CLOSED: [string, () => unknown][] = [
  ["gone", cleanup],
  // Not awaited: the answer may come before the page is drawn again.
  ["still leaving", () => void router.navigate("/orders/order_1")],
  ["left, and still drawn", () => router.navigate("/orders")],
]

/** An answer that comes when the test says so. */
const later = () => {
  let answer!: (value: unknown) => void
  let refuse!: (error: Error) => void
  const promise = new Promise((resolve, reject) => {
    answer = resolve
    refuse = reject
  })
  return { promise, answer, refuse }
}
const readAgain = () =>
  act(() => queryClient.invalidateQueries({ queryKey: ["orders", "detail"] }))

const settled = () => waitFor(() => expect(queryClient.isFetching()).toBe(0))

beforeEach(() => {
  localStorage.clear()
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
    mocks.changes,
    mocks.left,
    mocks.toast.success,
    mocks.toast.warning,
    mocks.toast.error,
  ]) {
    mock.mockReset()
  }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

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

  it("keeps the last answer when reading it again fails", async () => {
    mocks.order.current = orderOf(-1790)
    owes({ now: 500, coming: 1290 })
    await page()

    owes(new Error())
    await readAgain()
    await settled()

    expect(button()?.textContent).toMatch(/500/)
    expect(row("orders.summary.pending")).toMatch(/-500/)
    expect(row("orders.summary.coming_one")).toMatch(/1[.,]?290/)
  })

  it("asks once more when the answer gets lost, before taking core's amount", async () => {
    owes({ now: 500, coming: 1290 })
    const answer = mocks.fetch.getMockImplementation()!
    let reads = 0
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url.endsWith("/reversals") && !reads++) {
        throw new TypeError("Failed to fetch")
      }
      return answer(url)
    })
    show(<OrderSummarySection order={mocks.order.current} plugins={[]} />)

    await waitFor(() => expect(button()).not.toBeNull(), { timeout: 4000 })
    expect(button()?.textContent).toMatch(/500/)
  })

  it("shows core's amount when the plugin takes too long, and its own once it answers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const slow = later()
    mocks.fetch.mockReturnValue(slow.promise)
    show(<OrderSummarySection order={mocks.order.current} plugins={[]} />)
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(button()).toBeNull()

    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(button()?.textContent).toMatch(/1[.,]?290/)

    slow.answer({ money: { owed: { now: 500, coming: 1290 } } })
    await waitFor(() => expect(button()?.textContent).toMatch(/500/))
  })
})

const EXTRA =
  "La devolución todavía no llegó. Estos $ 800 van aparte: cuando llegue, le vas a reembolsar también $ 1.290. ¿Querés reembolsarlos igual?"
const question = (confirm: string, code = "refund_is_extra", key = "extra") =>
  Object.assign(new FetchError(EXTRA, "Bad Request", 400, code), {
    body: { type: "not_allowed", code, message: EXTRA, [key]: { confirm } },
  })

/** What gives the money, by its name: "Reembolsar $ 800,00", "Dar $ 800,00 de saldo". */
const SUBMIT =
  /^orders\.(payment\.refund(Amount|Action)|creditLines\.give(Amount)?)\b/

describe.each([
  ["the refund form", []],
  ["the form of a store with saldo", LOYALTY],
])("%s", (_, plugins) => {
  const amount = () =>
    screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement
  const type = (value: string) =>
    fireEvent.change(amount(), { target: { value } })
  const press = (name: string | RegExp = SUBMIT) =>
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
      { amount: 800, note: undefined, idempotency_key: KEY },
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
      { amount: 800, note: undefined, idempotency_key: KEY },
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
      { amount: 800, note: undefined, idempotency_key: KEY },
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

  /** The order as another window left it. */
  const refunded = (...amounts: number[]) => {
    const order = orderOf(0)
    order.payment_collections[0].payments[0].refunds = amounts.map(
      (amount, index) => ({ id: `ref_${index}`, amount })
    ) as any
    mocks.order.current = order
  }

  it("opens with the order's only payment and what is owed, though the address names none", async () => {
    owes({ now: 500, coming: 0 })
    mocks.refund.mockResolvedValueOnce({ payment: {} })
    await open("")

    await waitFor(() => expect(amount().value).toMatch(/^500/))
    expect(screen.getByRole("combobox").textContent).toMatch(/2[.,]?000/)
    press()

    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
    expect(mocks.refund.mock.calls[0].slice(0, 2)).toEqual([
      PAYMENT,
      { amount: 500, note: undefined, idempotency_key: KEY },
    ])
  })

  it("leaves the choice open between several payments", async () => {
    owes({ now: 500, coming: 0 })
    const { payments } = mocks.order.current.payment_collections[0]
    payments.push({ ...payments[0], id: "pay_other" })
    await open("")
    press()

    expect(
      await screen.findByText("orders.payment.selectPaymentRequired")
    ).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()
  })

  it("says that nothing is left of the payment, with no second yes to press", async () => {
    owes({ now: 0, coming: 0 })
    mocks.refund.mockImplementationOnce(async () => {
      // Another window gave it all back first.
      refunded(2000)
      throw question("yes-4", "order_changed", "given")
    })
    await open()
    type("2000")
    press()

    expect(await screen.findByText("orders.payment.refundNothingLeft")).toBe(
      screen.getByRole("alert").querySelector("p")
    )
    expect(
      screen.queryByRole("button", { name: "orders.payment.refundAnyway" })
    ).toBeNull()

    press()
    await waitFor(() =>
      expect(
        screen.getAllByText("orders.payment.refundNothingLeft")
      ).toHaveLength(2)
    )
    expect(mocks.refund).toHaveBeenCalledTimes(1)
  })

  it("says the most it can give back when asked for more than is left", async () => {
    owes({ now: 0, coming: 0 })
    refunded(1500)
    await open()
    type("800")
    press()

    expect(
      await screen.findByText(/^orders\.payment\.refundOverLeft .*500/)
    ).toBeTruthy()
    expect(mocks.refund).not.toHaveBeenCalled()

    mocks.refund.mockResolvedValueOnce({ payment: {} })
    type("500")
    press()
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
  })

  it("opens empty when a return on its way will give nothing", async () => {
    mocks.order.current = {
      ...orderOf(0),
      items: [{ detail: { return_requested_quantity: 1 } }],
    }
    owes({ now: 0, coming: 0 })
    await open()
    await settled()

    expect(amount().value).toBe("")
  })

  it("opens with the whole payment when nothing is owed and no return is on its way, as it did", async () => {
    mocks.order.current = {
      ...orderOf(0),
      items: [{ detail: { return_requested_quantity: 0 } }],
    }
    owes({ now: 0, coming: 0 })
    await open()
    await settled()

    await waitFor(() => expect(amount().value).toMatch(/^2[.,]?000/))
  })

  it("opens with the whole payment when core owes nothing and no plugin answers, as it did", async () => {
    mocks.order.current = orderOf(0)
    owes(new Error())
    await open()

    await waitFor(() => expect(amount().value).toMatch(/^2[.,]?000/))
  })

  it.each([
    ["the connection", () => new TypeError("Failed to fetch")],
    ["the server", () => new FetchError("Bad Gateway", "Bad Gateway", 502)],
  ])("keeps the yes when its answer is lost by %s", async (_name, error) => {
    await asked()

    mocks.refund.mockRejectedValueOnce(error())
    press("orders.payment.refundAnyway")
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
    expect(screen.getByRole("alert").textContent).toBe(EXTRA)

    mocks.refund.mockRejectedValueOnce(
      question("yes-2", "order_changed", "given")
    )
    press("orders.payment.refundAnyway")
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(3))
    expect(mocks.refund.mock.calls[2][1]).toMatchObject({ amount: 800 })
    expect(mocks.refund.mock.calls[2][3]).toEqual({
      "x-pagly-extra-refund": "yes-1",
    })
  })

  it("sends one at a time, and says that it went", async () => {
    await asked()
    const first = later()
    mocks.refund.mockReturnValueOnce(first.promise)
    const enter = () =>
      fireEvent.keyDown(amount(), { key: "Enter", ctrlKey: true })
    enter()
    enter()
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(2))
    enter()
    await act(async () => first.answer({ payment: {} }))

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    expect(mocks.toast.success).toHaveBeenCalledTimes(1)
    // Nor while it closes.
    enter()
    await act(() => new Promise((done) => setTimeout(done, 50)))
    expect(mocks.refund).toHaveBeenCalledTimes(2)
    expect(mocks.toast.error).not.toHaveBeenCalled()
  })

  describe.each(CLOSED)("closed before the answer, %s", (_, close) => {
    const closed = async () => {
      owes({ now: 0, coming: 1290 })
      await open()
      const sent = later()
      mocks.refund.mockReturnValueOnce(sent.promise)
      type("800")
      press()
      await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
      await close()
      return sent
    }
    const ORDER = { description: "orders.refundClosed.order #1042" }

    it("says that it went and of which order, and takes nobody anywhere", async () => {
      const sent = await closed()
      sent.answer({ payment: {} })

      await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledTimes(1))
      expect(mocks.toast.success.mock.calls[0]).toEqual([
        expect.stringContaining("orders.payment.refundPaymentSuccess"),
        ORDER,
      ])
      expect(mocks.left).not.toHaveBeenCalled()
    })

    it.each([
      ["refund_is_extra", "extra"],
      ["order_changed", "given"],
    ])(
      "says that nothing went when it was asked about (%s)",
      async (code, key) => {
        const sent = await closed()
        sent.refuse(question("yes-1", code, key))

        await waitFor(() =>
          expect(mocks.toast.warning.mock.calls).toEqual([
            [
              "orders.refundClosed.notRefunded #1042",
              { description: "orders.refundClosed.unconfirmed" },
            ],
          ])
        )
        expect(mocks.toast.error).not.toHaveBeenCalled()
      }
    )

    it.each([
      [
        "a refusal",
        () => new FetchError("No se puede", "Bad Request", 400, "order_busy"),
        "No se puede",
      ],
      [
        "an answer that got lost",
        () => new TypeError("Failed to fetch"),
        expect.stringMatching(/^orders\.payment\.answerLost .*800/),
      ],
    ])(
      "says %s with its order, and not that nothing went",
      async (_, error, words) => {
        const sent = await closed()
        sent.refuse(error())

        await waitFor(() =>
          expect(mocks.toast.error.mock.calls).toEqual([[words, ORDER]])
        )
        expect(mocks.toast.warning).not.toHaveBeenCalled()
      }
    )
  })

  describe("going straight to another order", () => {
    const OTHER = "pay_02JABCDEFGHIJKLMNOPQRSTUVW"
    let go!: (to: string) => void
    const Drawer = () => {
      go = useNavigate()
      return <OrderCreateRefund />
    }
    /** The second order was looked at before, so its form is there at once. */
    const both = async () => {
      const other = orderOf(-1290)
      other.payment_collections[0].payments[0].id = OTHER
      mocks.other.current = { ...other, id: "order_2", display_id: 1043 }
      mocks.fetch.mockResolvedValue({ money: { owed: { now: 0, coming: 1 } } })
      mocks.plugins.current = plugins
      for (const at of [
        `/orders/order_2/refund?paymentId=${OTHER}`,
        `/orders/order_1/refund?paymentId=${PAYMENT}`,
      ]) {
        cleanup()
        show(<Drawer />, at)
        await screen.findByRole("textbox", { name: "fields.amount" })
        await settled()
      }
    }
    const move = () =>
      act(async () => go(`/orders/order_2/refund?paymentId=${OTHER}`))

    it("takes no question, amount nor yes along", async () => {
      await both()
      mocks.refund.mockRejectedValueOnce(question("yes-1"))
      type("800")
      press()
      await screen.findByRole("alert")
      await move()

      expect(screen.queryByRole("alert")).toBeNull()
      expect(amount().value).toBe("")

      mocks.refund.mockResolvedValueOnce({ payment: {} })
      type("800")
      press()
      await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(2))
      expect(mocks.refund.mock.calls[1][0]).toBe(OTHER)
      expect(mocks.refund.mock.calls[1][3]).toBeUndefined()
    })

    it("says what came of the first one's, and leaves the second one's form alone", async () => {
      await both()
      const sent = later()
      mocks.refund.mockReturnValueOnce(sent.promise)
      type("800")
      press()
      await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(1))
      await move()
      type("55")
      await act(async () => sent.answer({ payment: {} }))

      await waitFor(() =>
        expect(mocks.toast.success.mock.calls[0]?.[1]).toEqual({
          description: "orders.refundClosed.order #1042",
        })
      )
      expect(mocks.left).not.toHaveBeenCalled()
      expect(amount().value).toMatch(/^55/)
    })
  })

  it("holds the amount while it is being answered, and says the refusal if it changed all the same", async () => {
    owes({ now: 0, coming: 1290 })
    await open()
    const sent = later()
    mocks.refund.mockReturnValueOnce(sent.promise)
    type("800")
    press()
    await waitFor(() => expect(amount().readOnly).toBe(true))

    type("900")
    await act(async () => sent.refuse(question("yes-800")))
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(EXTRA))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(amount().readOnly).toBe(false)

    mocks.refund.mockResolvedValueOnce({ payment: {} })
    press()
    await waitFor(() => expect(mocks.refund).toHaveBeenCalledTimes(2))
    expect(mocks.refund.mock.calls[1][3]).toBeUndefined()
  })

  it("never writes over what was typed", async () => {
    owes({ now: 500, coming: 1290 })
    await open("")
    type("321")

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })
    fireEvent.click(await screen.findByRole("option"))
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull())
    expect(amount().value).toMatch(/^321/)

    for (const next of [new Error(), { now: 700, coming: 1090 }]) {
      owes(next)
      await readAgain()
      await settled()
      expect(amount().value).toMatch(/^321/)
    }
  })

  it("stays open while what is owed is read again after a read that failed", async () => {
    owes(new Error())
    await open()
    mocks.fetch.mockReturnValue(new Promise(() => {}))
    mocks.refund.mockRejectedValueOnce(question("yes-1"))
    type("800")
    press()

    expect((await screen.findByRole("alert")).textContent).toBe(EXTRA)
    await waitFor(() => expect(queryClient.isFetching()).toBe(1))
    expect(amount().value).toMatch(/^800/)
    expect(screen.getByRole("alert").textContent).toBe(EXTRA)
  })

  it("follows what is owed while nobody typed", async () => {
    owes({ now: 500, coming: 1290 })
    await open()
    await waitFor(() => expect(amount().value).toMatch(/^500/))

    owes(new Error())
    await readAgain()
    await settled()
    expect(amount().value).toMatch(/^500/)

    owes({ now: 0, coming: 1290 })
    await readAgain()
    await waitFor(() => expect(amount().value).toBe(""))
  })

  it("reads what is owed again after the order changed, and leaves the question as it was asked", async () => {
    owes({ now: 500, coming: 0 })
    await open()
    await waitFor(() => expect(amount().value).toMatch(/^500/))
    owes({ now: 0, coming: 0 })
    const reads = mocks.fetch.mock.calls.length
    mocks.refund.mockRejectedValueOnce(
      question("yes-1", "order_changed", "given")
    )
    press()

    await screen.findByRole("alert")
    await waitFor(() =>
      expect(mocks.fetch.mock.calls.length).toBeGreaterThan(reads)
    )
    await settled()
    expect(amount().value).toMatch(/^500/)
    expect(screen.getByRole("alert").textContent).toBe(EXTRA)
  })

  it("opens with core's amount when the plugin takes too long, and keeps what is typed when it answers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const slow = later()
    mocks.fetch.mockReturnValue(slow.promise)
    mocks.plugins.current = plugins
    show(<OrderCreateRefund />, `/orders/order_1/refund?paymentId=${PAYMENT}`)
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(amount().value).toMatch(/^1[.,]?290/)

    type("321")
    await act(async () =>
      slow.answer({ money: { owed: { now: 500, coming: 1290 } } })
    )
    await settled()
    expect(amount().value).toMatch(/^321/)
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
    fireEvent.click(screen.getByRole("button", { name: SUBMIT }))

    expect((await screen.findByRole("alert")).textContent).toBe(EXTRA)
    expect(mocks.credit.mock.calls[0]).toEqual([
      "order_1",
      {
        amount: -800,
        reference: "refund",
        reference_id: "order_1",
        idempotency_key: KEY,
      },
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
    fireEvent.click(screen.getByRole("button", { name: SUBMIT }))
    await screen.findByRole("alert")

    fireEvent.click(screen.getByRole("radio", { name: /creditLine$/ }))
    expect(screen.queryByRole("alert")).toBeNull()
    fireEvent.change(amount(), { target: { value: "800" } })
    mocks.credit.mockResolvedValueOnce({ order: {} })
    fireEvent.click(screen.getByRole("button", { name: SUBMIT }))

    await waitFor(() => expect(mocks.credit).toHaveBeenCalledTimes(1))
    expect(mocks.credit.mock.calls[0][3]).toBeUndefined()
  })

  const askedInSaldo = async () => {
    await open({ now: 500, coming: 0 })
    await waitFor(() => expect(amount().value).toMatch(/^500/))
    fireEvent.change(amount(), { target: { value: "800" } })
    mocks.credit.mockRejectedValueOnce(question("yes-saldo"))
    fireEvent.click(screen.getByRole("button", { name: SUBMIT }))
    await screen.findByRole("alert")
  }
  const giveAnyway = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "orders.creditLines.giveAnyway" })
    )

  it("keeps the yes when its answer is lost, though nothing is owed by then", async () => {
    await askedInSaldo()
    owes({ now: 0, coming: 0 })
    mocks.credit.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    giveAnyway()
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
    await settled()
    expect(amount().value).toMatch(/^800/)

    giveAnyway()
    await waitFor(() => expect(mocks.credit).toHaveBeenCalledTimes(3))
    expect(mocks.credit.mock.calls[2][3]).toEqual({
      "x-pagly-extra-refund": "yes-saldo",
    })
  })

  it("is given one at a time, and says that it went", async () => {
    await askedInSaldo()
    const first = later()
    mocks.credit.mockReturnValueOnce(first.promise)
    fireEvent.keyDown(amount(), { key: "Enter", ctrlKey: true })
    fireEvent.keyDown(amount(), { key: "Enter", ctrlKey: true })
    await waitFor(() => expect(amount().readOnly).toBe(true))
    fireEvent.keyDown(amount(), { key: "Enter", ctrlKey: true })
    await act(async () => first.answer({ order: {} }))

    await waitFor(() => expect(mocks.left).toHaveBeenCalledTimes(1))
    expect(mocks.credit).toHaveBeenCalledTimes(2)
    expect(mocks.toast.success).toHaveBeenCalledTimes(1)
  })

  it("never writes over what was typed", async () => {
    await open({ now: 500, coming: 1290 })
    await waitFor(() => expect(amount().value).toMatch(/^500/))
    fireEvent.change(amount(), { target: { value: "321" } })

    for (const next of [new Error(), { now: 700, coming: 1090 }]) {
      owes(next)
      await readAgain()
      await settled()
      expect(amount().value).toMatch(/^321/)
    }
    fireEvent.click(screen.getByRole("radio", { name: /paymentMethod$/ }))
    fireEvent.click(screen.getByRole("radio", { name: /creditLine$/ }))
    expect(amount().value).toMatch(/^321/)
  })

  it.each(CLOSED)(
    "closed before the answer, %s, says that none was given when it was asked about",
    async (_, close) => {
      await open({ now: 0, coming: 1290 })
      const sent = later()
      mocks.credit.mockReturnValueOnce(sent.promise)
      fireEvent.change(amount(), { target: { value: "800" } })
      fireEvent.click(screen.getByRole("button", { name: SUBMIT }))
      await waitFor(() => expect(mocks.credit).toHaveBeenCalledTimes(1))
      await close()
      sent.refuse(question("yes-saldo"))

      await waitFor(() =>
        expect(mocks.toast.warning.mock.calls).toEqual([
          [
            "orders.refundClosed.notGiven #1042",
            { description: "orders.refundClosed.unconfirmed" },
          ],
        ])
      )
      expect(mocks.toast.error).not.toHaveBeenCalled()
    }
  )

  it("takes no question nor yes to another order", async () => {
    const other = orderOf(-1290)
    mocks.other.current = { ...other, id: "order_2", display_id: 1043 }
    mocks.fetch.mockResolvedValue({ money: { owed: { now: 0, coming: 1 } } })
    let go!: (to: string) => void
    const Drawer = () => {
      go = useNavigate()
      return <OrderCreateRefund />
    }
    for (const id of ["order_2", "order_1"]) {
      cleanup()
      show(<Drawer />, `/orders/${id}/refund?paymentId=${PAYMENT}`)
      await screen.findByRole("textbox", { name: "fields.amount" })
      await settled()
    }
    const give = () => {
      fireEvent.click(screen.getByRole("radio", { name: /creditLine$/ }))
      fireEvent.change(amount(), { target: { value: "800" } })
      fireEvent.click(
        screen.getByRole("button", { name: /creditLines\.give/ })
      )
    }
    mocks.credit.mockRejectedValueOnce(question("yes-saldo"))
    give()
    await screen.findByRole("alert")
    await act(async () => go(`/orders/order_2/refund?paymentId=${PAYMENT}`))
    expect(screen.queryByRole("alert")).toBeNull()

    mocks.credit.mockResolvedValueOnce({ order: {} })
    give()
    await waitFor(() => expect(mocks.credit).toHaveBeenCalledTimes(2))
    expect(mocks.credit.mock.calls[1][0]).toBe("order_2")
    expect(mocks.credit.mock.calls[1][3]).toBeUndefined()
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

/** What was given can't be given again by pressing again. */
describe.each([
  ["the refund form", "refund", []],
  ["the form of a store with saldo, in money", "refund", LOYALTY],
  ["the form of a store with saldo, in saldo", "saldo", LOYALTY],
])("an answer that was lost, on %s", (_, kind, plugins) => {
  const inSaldo = kind === "saldo"
  const words = inSaldo ? "orders.creditLines" : "orders.payment"
  const sent = inSaldo ? mocks.credit : mocks.refund
  const LOST = () => new TypeError("Failed to fetch")
  const BUSY = () =>
    new FetchError("No se puede", "Bad Request", 400, "order_busy")

  const amount = () =>
    screen.getByRole("textbox", { name: "fields.amount" }) as HTMLInputElement
  const press = () =>
    fireEvent.click(screen.getByRole("button", { name: SUBMIT }))
  const type = (value: string) =>
    fireEvent.change(amount(), { target: { value } })
  const open = async () => {
    cleanup()
    mocks.plugins.current = plugins
    show(<OrderCreateRefund />, `/orders/order_1/refund?paymentId=${PAYMENT}`)
    await screen.findByRole("textbox", { name: "fields.amount" })
    if (inSaldo) {
      fireEvent.click(screen.getByRole("radio", { name: /creditLine$/ }))
    }
    await settled()
  }
  const give = async (value: string) => {
    type(value)
    const times = sent.mock.calls.length + 1
    press()
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(times))
    await settled()
  }
  const bodies = () =>
    sent.mock.calls.map(([, { amount, idempotency_key }]) => ({
      amount: Math.abs(amount),
      key: idempotency_key,
    }))
  const lose = async (value: string) => {
    sent.mockRejectedValueOnce(LOST())
    await give(value)
  }
  /** The order as the server has it, with what was given by its key. */
  const has = (
    key: string,
    value: number,
    { status = "succeeded", isBooked = true, isAnothers = false } = {}
  ) => {
    if (inSaldo) {
      mocks.changes.mockResolvedValue({
        order_changes: [
          { status: "confirmed", metadata: { idempotency_key: key } },
        ],
      })
      return
    }
    const order = orderOf(0)
    order.payment_collections[0].payments[0].refunds = [
      {
        id: "ref_1",
        amount: value,
        idempotency_key: isAnothers ? "another-press" : key,
        status,
      },
    ] as any
    Object.assign(order.payment_collections[0].payments[0], {
      metadata: isAnothers ? { pagly_sent_as: { [key]: "another-press" } } : null,
    })
    mocks.order.current = {
      ...order,
      transactions: isBooked
        ? [{ reference: "refund", reference_id: "ref_1", amount: -value }]
        : [],
    }
  }
  /** As if this long had gone by since then. */
  const goBy = (ms: number) => {
    const now = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(now + ms)
  }
  const says = async (word: string) => {
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(
        new RegExp(`^${words}.${word} .*300`)
      )
    )
    await settled()
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    owes({ now: 1290, coming: 0 })
    mocks.changes.mockResolvedValue({ order_changes: [] })
    mocks.refund.mockResolvedValue({ payment: {} })
    mocks.credit.mockResolvedValue({ order: {} })
  })

  it("says that nobody knows, and that pressing again doesn't give it twice", async () => {
    await open()
    await lose("300")

    expect(mocks.toast.error.mock.calls).toEqual([
      [expect.stringMatching(new RegExp(`^${words}.answerLost .*300`))],
    ])
    expect(mocks.left).not.toHaveBeenCalled()
  })

  it("sends the same one when it is pressed again, and says it was made once", async () => {
    await open()
    await lose("300")
    await give("300")

    const [first, again] = bodies()
    expect(first).toEqual({ amount: 300, key: KEY })
    expect(again).toEqual(first)
    expect(mocks.toast.success.mock.calls).toEqual([
      [expect.stringMatching(new RegExp(`^${words}.madeOnce .*300`))],
    ])
    expect(mocks.left).toHaveBeenCalledTimes(1)
  })

  it("sends the same one after the page is loaded again", async () => {
    await open()
    await lose("300")
    has(bodies()[0].key, 300)
    await open()
    await give("300")

    const [first, again] = bodies()
    expect(again).toEqual(first)
  })

  it("is a new one after the first was confirmed", async () => {
    await open()
    await give("300")
    await open()
    await give("300")

    const [first, second] = bodies()
    expect(second).toEqual({ amount: 300, key: KEY })
    expect(second.key).not.toEqual(first.key)
  })

  it("sends the same one after a refusal", async () => {
    await open()
    sent.mockRejectedValueOnce(
      new FetchError("La tarjeta no contestó", "Bad Request", 400, "refund_no")
    )
    await give("300")
    await give("300")

    const [first, again] = bodies()
    expect(again).toEqual(first)
    expect(mocks.toast.success.mock.calls[0][0]).not.toMatch(/madeOnce/)
  })

  it("is another one for another amount, with nothing lost", async () => {
    await open()
    sent.mockRejectedValueOnce(
      new FetchError("La tarjeta no contestó", "Bad Request", 400, "refund_no")
    )
    await give("300")
    await give("200")

    const [first, second] = bodies()
    expect(second).toEqual({ amount: 200, key: KEY })
    expect(second.key).not.toEqual(first.key)
  })

  it("reads the order before it sends another amount, and says what was made and what is left", async () => {
    await open()
    await lose("300")
    has(bodies()[0].key, 300)
    type("200")
    press()

    expect((await screen.findByRole("alert")).textContent).toMatch(
      new RegExp(
        inSaldo ? `^${words}.wasMade .*300` : `^${words}.wasMade .*300.*1[.,]?700`
      )
    )
    await settled()
    expect(sent).toHaveBeenCalledTimes(1)
    expect(amount().value).toMatch(/^200/)

    await give("200")
    expect(bodies()[1]).toEqual({ amount: 200, key: KEY })
    expect(bodies()[1].key).not.toEqual(bodies()[0].key)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("says that it may still be on its way while it can be, and sends nothing else", async () => {
    await open()
    await lose("300")

    for (const _ of [1, 2]) {
      type("200")
      press()
      await says("stillGoing")
    }
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it("says that the order doesn't have the first one, and keeps it the same if it is wanted after all", async () => {
    await open()
    await lose("300")
    goBy(3 * 60 * 1000)
    type("200")
    press()

    await says("wasNotMade")
    expect(sent).toHaveBeenCalledTimes(1)

    await give("300")
    const [first, again] = bodies()
    expect(again).toEqual(first)
  })

  it("sends nothing else when the order can't be read", async () => {
    await open()
    await lose("300")
    mocks.toast.error.mockClear()
    mocks.changes.mockRejectedValue(LOST())
    mocks.order.current = Promise.reject(LOST())
    mocks.order.current.catch(() => {})
    type("200")
    press()

    await waitFor(() =>
      expect(mocks.toast.error.mock.calls).toEqual([[`${words}.readFailed`]])
    )
    expect(sent).toHaveBeenCalledTimes(1)
    mocks.order.current = orderOf(-1290)
  })

  it("still knows nothing when the order is busy the second time, and sends no other amount", async () => {
    await open()
    await lose("300")
    sent.mockRejectedValueOnce(BUSY())
    await give("300")

    type("200")
    press()
    await says("stillGoing")
    expect(sent).toHaveBeenCalledTimes(2)
  })

  it("sends another amount after a busy order, with nothing lost", async () => {
    await open()
    sent.mockRejectedValueOnce(BUSY())
    await give("300")
    await give("200")

    expect(bodies().map(({ amount }) => amount)).toEqual([300, 200])
  })

  it("says that it is still being made, and sends the same one next", async () => {
    await open()
    sent.mockRejectedValueOnce(
      new FetchError("Conflict", "Conflict", 409, "invalid_state_error")
    )
    await give("300")

    expect(mocks.toast.error.mock.calls).toEqual([
      [expect.stringMatching(new RegExp(`^${words}.stillGoing .*300`))],
    ])
    await give("300")
    const [first, again] = bodies()
    expect(again).toEqual(first)
  })

  if (!inSaldo) {
    it("sends nothing else while the first one is still being made", async () => {
      await open()
      await lose("300")
      has(bodies()[0].key, 300, { status: "pending" })

      for (const _ of [1, 2]) {
        type("200")
        press()
        await says("stillGoing")
      }
      expect(sent).toHaveBeenCalledTimes(1)
    })

    it("waits too for one that went and the order doesn't count yet", async () => {
      await open()
      await lose("300")
      has(bodies()[0].key, 300, { isBooked: false })
      type("200")
      press()

      await says("stillGoing")
      expect(sent).toHaveBeenCalledTimes(1)
    })

    it("finds the one the store made with the key of another press", async () => {
      await open()
      await lose("300")
      has(bodies()[0].key, 300, { isAnothers: true })
      type("200")
      press()

      await says("wasMade")
    })

    it("says what is left once a spent gift card is taken off, as it is now", async () => {
      const keeps = (left: number) =>
        mocks.fetch.mockResolvedValue({
          reversals: [],
          money: {
            owed: { now: 0, coming: 0 },
            cancel: {
              back: left ? [{ to: "payment", amount: left }] : [],
              kept: 1000,
              cards: [],
            },
          },
        })
      keeps(300)
      await open()
      await lose("300")
      has(bodies()[0].key, 300)
      keeps(0)
      type("200")
      press()

      await says("wasMadeNothingLeft")
    })
  }

  it("keeps it by itself when the browser keeps nothing", async () => {
    const broken = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError")
      })
    try {
      await open()
      await lose("300")
      await give("300")

      const [first, again] = bodies()
      expect(first).toEqual({ amount: 300, key: KEY })
      expect(again).toEqual(first)
    } finally {
      broken.mockRestore()
    }
  })

  it("keeps it by itself when the browser stops keeping things, over what it kept before", async () => {
    await open()
    sent.mockRejectedValueOnce(
      new FetchError("La tarjeta no contestó", "Bad Request", 400, "refund_no")
    )
    await give("100")
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    await lose("300")
    await give("300")

    const [, first, again] = bodies()
    expect(first).toEqual({ amount: 300, key: KEY })
    expect(again).toEqual(first)
  })

  it("opens with the order as it is now, not as the page read it before", async () => {
    // As the admin's: what was read a moment ago is taken as good.
    queryClient.setDefaultOptions({
      queries: { retry: false, staleTime: 90000 },
    })
    await open()
    const reads = mocks.fetch.mock.calls.length
    owes({ now: 990, coming: 0 })
    await open()

    expect(mocks.fetch.mock.calls.length).toBeGreaterThan(reads)
    if (!inSaldo) {
      expect(amount().value).toMatch(/^990/)
    }
  })
})
