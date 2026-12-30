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
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest"

const mocks = vi.hoisted(() => ({
  /** Every request a form makes, by its hook's name. */
  calls: {} as Record<string, Mock<(payload: unknown) => unknown>>,
  last: {} as Record<string, Promise<unknown>>,
  prompt: vi.fn(),
  left: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

/** Each hook of a file of requests, answered by its own mock. */
const requests = vi.hoisted(
  () => async (load: () => Promise<object>) =>
    Object.fromEntries(
      Object.entries(await load()).map(([name, value]) => [
        name,
        !name.startsWith("use")
          ? value
          : () => ({
              isPending: false,
              // As the library does: only the last call's options are told.
              mutateAsync: (payload: unknown, options?: any) => {
                const answer = (mocks.calls[name] ??= vi.fn(async () => ({})))
                const request = Promise.resolve(answer(payload))
                const isLast = () => mocks.last[name] === request
                mocks.last[name] = request
                request.catch(
                  (error) => isLast() && options?.onError?.(error)
                )
                return request.then((data) => {
                  if (isLast()) {
                    options?.onSuccess?.(data)
                  }
                  return data
                })
              },
            }),
      ])
    )
)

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
vi.mock("../../../../lib/client", () => ({
  sdk: { admin: { productVariant: { list: async () => ({ variants: [] }) } } },
}))
vi.mock("../../../../hooks/api/claims", requests)
vi.mock("../../../../hooks/api/exchanges", requests)
vi.mock("../../../../hooks/api/returns", requests)
vi.mock("../../../../hooks/api/orders", requests)
vi.mock("../../../../hooks/api/shipping-options", requests)
vi.mock("../../../../hooks/api/stock-locations", requests)
vi.mock("../../../../hooks/api", requests)
vi.mock("../../../../components/inputs/combobox", () => ({
  Combobox: () => null,
}))
vi.mock("../../../../components/common/action-menu", () => ({
  ActionMenu: () => null,
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  const Modal = Object.assign(Pass, {
    Form: ({ form, children }: { form: any; children?: ReactNode }) => (
      <FormProvider {...form}>{children}</FormProvider>
    ),
    Header: Pass,
    Body: Pass,
    Footer: Pass,
    Close: Pass,
  })

  return {
    RouteFocusModal: Modal,
    RouteDrawer: Modal,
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

import { ClaimCreateForm } from "../../order-create-claim/components/claim-create-form"
import { ExchangeCreateForm } from "../../order-create-exchange/components/exchange-create-form"
import { ReturnCreateForm } from "../../order-create-return/components/return-create-form"
import { OrderReceiveReturnForm } from "../../order-receive-return/components/order-receive-return-form"

const mug = {
  id: "mug",
  title: "Taza",
  product_title: "Taza",
  variant_id: "variant_mug",
  quantity: 5,
}
const order = {
  id: "order_1",
  currency_code: "uyu",
  total: 100,
  items: [mug, { ...mug, id: "bowl", title: "Bol" }],
} as any

const action = (name: string, over = {}) => ({
  id: `act_${name}`,
  action: name,
  claim_id: "claim_1",
  exchange_id: "exchange_1",
  return_id: "return_1",
  details: { quantity: 1 },
  ...over,
})

const preview = (over = {}) =>
  ({
    total: 100,
    return_requested_total: 100,
    summary: { pending_difference: 0, transaction_total: 100 },
    order_change: { id: "ordch_1", return_id: "return_1" },
    items: [
      {
        ...mug,
        total: 100,
        return_requested_total: 100,
        detail: { quantity: 5, return_requested_quantity: 1 },
        actions: [action("RETURN_ITEM")],
      },
      {
        ...mug,
        id: "plate",
        title: "Plato",
        variant_id: "variant_plate",
        total: 100,
        quantity: 1,
        detail: { quantity: 1, return_requested_quantity: 0 },
        actions: [action("ITEM_ADD", { return_id: undefined })],
      },
    ],
    shipping_methods: [
      {
        id: "back",
        shipping_option_id: "so_back",
        total: 100,
        actions: [action("SHIPPING_ADD", { id: "act_back" })],
      },
      {
        id: "out",
        shipping_option_id: "so_out",
        total: 200,
        actions: [action("SHIPPING_ADD", { id: "act_out", return_id: null })],
      },
    ],
    ...over,
  }) as any

const twoLines = () => {
  const { items } = preview()
  return preview({
    items: [
      items[0],
      {
        ...items[0],
        id: "bowl",
        actions: [action("RETURN_ITEM", { id: "act_bowl" })],
      },
    ],
  })
}

const showClaim = (shown = preview()) =>
  render(
    <ClaimCreateForm
      order={order}
      claim={{ id: "claim_1" } as any}
      preview={shown}
      orderReturn={{ id: "return_1" } as any}
    />
  )
const showExchange = () =>
  render(
    <ExchangeCreateForm
      order={order}
      exchange={{ id: "exchange_1" } as any}
      preview={preview()}
      orderReturn={{ id: "return_1" } as any}
    />
  )
const showReturn = () => {
  const { items, shipping_methods } = preview()
  render(
    <ReturnCreateForm
      order={order}
      activeReturn={{ id: "return_1" } as any}
      preview={preview({
        items: [items[0]],
        shipping_methods: [shipping_methods[0]],
      })}
    />
  )
}
/** Five mugs to receive, two of them counted already. */
const showReceive = () =>
  render(
    <OrderReceiveReturnForm
      order={order}
      preview={preview({
        items: [
          {
            ...mug,
            detail: {},
            actions: [
              action("RECEIVE_RETURN_ITEM", { details: { quantity: 2 } }),
            ],
          },
        ],
      })}
      orderReturn={
        { id: "return_1", items: [{ item_id: "mug", quantity: 5 }] } as any
      }
    />
  )

/** Long enough for whatever was set off, the form's first values too. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 30)))

const input = async (name: string) => {
  await settle()
  const found = document.querySelector<HTMLInputElement>(`[name="${name}"]`)
  expect(found).toBeTruthy()
  return found!
}

/** The amount of a shipping method, once its pencil is pressed. */
const amount = (id: string, pencil: number) => async () => {
  await settle()
  fireEvent.click(
    [...document.querySelectorAll("button")].filter(
      (button) => button.querySelector("svg") && !button.textContent
    )[pencil]
  )
  const found = document.getElementById(id) as HTMLInputElement
  expect(found).toBeTruthy()
  return found
}
const QUANTITY = "inbound_items.0.quantity"

const typeIn = (field: HTMLInputElement, text: string) => {
  act(() => field.focus())
  fireEvent.change(field, { target: { value: text } })
}
const pressKeys = (field: HTMLElement) =>
  fireEvent.keyDown(field, { key: "Enter", ctrlKey: true })

/** As a mouse does: it leaves the field as it goes down on the button. */
const click = (field: HTMLElement) => {
  const button = document.querySelector<HTMLElement>('button[type="submit"]')!
  fireEvent.pointerDown(button)
  act(() => field.blur())
  fireEvent.click(button)
}

const CONFIRMS = [
  "useClaimConfirmRequest",
  "useExchangeConfirmRequest",
  "useConfirmReturnRequest",
  "useConfirmReturnReceive",
]
const confirmed = () =>
  CONFIRMS.filter((name) => mocks.calls[name]?.mock.calls.length)

beforeEach(() => {
  mocks.calls = {}
  mocks.left.mockReset()
  mocks.toast.error.mockReset()
  mocks.prompt.mockReset().mockResolvedValue(true)
})
afterEach(cleanup)

describe.each([
  {
    what: "a claim's quantity to return",
    show: showClaim,
    field: () => input(QUANTITY),
    save: "useUpdateClaimInboundItem",
    payload: { actionId: "act_RETURN_ITEM", quantity: 3 },
    was: "1",
  },
  {
    what: "a claim's quantity to send",
    show: showClaim,
    field: () => input("outbound_items.0.quantity"),
    save: "useUpdateClaimOutboundItems",
    payload: { actionId: "act_ITEM_ADD", quantity: 3 },
    was: "1",
  },
  {
    what: "what a claim charges to bring it back",
    show: showClaim,
    field: amount("js-shipping-inbound-input", 0),
    save: "useUpdateClaimInboundShipping",
    payload: { actionId: "act_back", custom_amount: 3 },
  },
  {
    what: "what a claim charges to send it",
    show: showClaim,
    field: amount("js-shipping-outbound-input", 1),
    save: "useUpdateClaimOutboundShipping",
    payload: { actionId: "act_out", custom_amount: 3 },
  },
  {
    what: "an exchange's quantity to return",
    show: showExchange,
    field: () => input(QUANTITY),
    save: "useUpdateExchangeInboundItem",
    payload: { actionId: "act_RETURN_ITEM", quantity: 3 },
    was: "1",
  },
  {
    what: "an exchange's quantity to send",
    show: showExchange,
    field: () => input("outbound_items.0.quantity"),
    save: "useUpdateExchangeOutboundItems",
    payload: { actionId: "act_ITEM_ADD", quantity: 3 },
    was: "1",
  },
  {
    what: "what an exchange charges to bring it back",
    show: showExchange,
    field: amount("js-inbound-shipping-input", 0),
    save: "useUpdateExchangeInboundShipping",
    payload: { actionId: "act_back", custom_amount: 3 },
  },
  {
    what: "what an exchange charges to send it",
    show: showExchange,
    field: amount("js-outbound-shipping-input", 1),
    save: "useUpdateExchangeOutboundShipping",
    payload: { actionId: "act_out", custom_amount: 3 },
  },
  {
    what: "a return's quantity",
    show: showReturn,
    field: () => input("items.0.quantity"),
    save: "useUpdateReturnItem",
    payload: { actionId: "act_RETURN_ITEM", quantity: 3 },
    was: "1",
  },
  {
    what: "how many of a return arrived",
    show: showReceive,
    field: () => input("items.0.quantity"),
    save: "useUpdateReceiveItem",
    payload: { actionId: "act_RECEIVE_RETURN_ITEM", quantity: 3 },
    was: "2",
  },
])("$what, still being typed", ({ show, field, save, payload, was }) => {
  it.each([
    ["Ctrl+Enter", pressKeys],
    ["its button", click],
  ])("is saved before %s confirms", async (_, press) => {
    let done = (_answer: object) => {}
    mocks.calls[save] = vi.fn(() => new Promise((resolve) => (done = resolve)))
    show()
    const typed = await field()
    typeIn(typed, "3")
    press(typed)
    await settle()

    expect(mocks.calls[save]).toHaveBeenLastCalledWith(payload)
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(confirmed()).toEqual([])

    done({})
    await waitFor(() => expect(confirmed()).toHaveLength(1))
  })

  it.each([
    ["Ctrl+Enter", pressKeys],
    ["its button", click],
  ])("stops %s when it is refused, and says why", async (_, press) => {
    mocks.calls[save] = vi.fn().mockRejectedValue(new Error("Sin stock"))
    show()
    const typed = await field()
    typeIn(typed, "3")
    press(typed)
    await settle()

    expect(mocks.calls[save]).toHaveBeenCalled()
    expect(mocks.toast.error).toHaveBeenCalledWith("Sin stock")
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(confirmed()).toEqual([])
    if (was) {
      // What will be sent is what is on the page.
      expect((await field()).value).toBe(was)
    }

    // Seen, and pressed again: it goes with what is on the page.
    click(typed)
    await waitFor(() => expect(confirmed()).toHaveLength(1))
  })
})

describe("more than a return waits for", () => {
  it.each([
    ["Ctrl+Enter", pressKeys],
    ["its button", click],
  ])("isn't received with %s, which says so", async (_, press) => {
    showReceive()
    const typed = await input("items.0.quantity")
    typeIn(typed, "9")
    press(typed)
    await settle()

    expect(mocks.toast.error).toHaveBeenCalledWith(
      "orders.returns.receive.toast.errorLargeValue"
    )
    expect(confirmed()).toEqual([])
    expect(typed.value).toBe("2")
  })

  it("isn't written off either", async () => {
    showReceive()
    await input("items.0.quantity")
    fireEvent.click(document.querySelector('button[type="button"]')!)
    const typed = await input("items.0.dismissed_quantity")
    typeIn(typed, "9")
    pressKeys(typed)
    await settle()

    expect(mocks.toast.error).toHaveBeenCalledWith(
      "orders.returns.receive.toast.errorLargeDamagedValue"
    )
    expect(confirmed()).toEqual([])
  })
})

it("says why the first of two quantities was refused, and puts it back", async () => {
  // Both lines are saved by one mutation, which calls back for its last save alone.
  const save = vi.fn(async (payload: any) => {
    await new Promise((done) => setTimeout(done, 5))
    if (payload.quantity === 4) {
      throw new Error("Sin stock")
    }
    return {}
  })
  mocks.calls.useUpdateClaimInboundItem = save
  showClaim(twoLines())
  const first = await input(QUANTITY)
  const second = await input("inbound_items.1.quantity")
  typeIn(first, "4")
  typeIn(second, "2")
  pressKeys(second)
  await settle()

  expect(save).toHaveBeenCalledTimes(2)
  expect(mocks.toast.error).toHaveBeenCalledWith("Sin stock")
  expect(first.value).toBe("1")
  expect(mocks.prompt).not.toHaveBeenCalled()
})

it("asks once for two presses in a row", async () => {
  mocks.calls.useUpdateClaimInboundItem = vi.fn(
    () => new Promise((done) => setTimeout(done, 10))
  )
  mocks.prompt.mockReturnValue(new Promise(() => {}))
  showClaim()
  const typed = await input(QUANTITY)
  typeIn(typed, "3")
  pressKeys(typed)
  pressKeys(typed)
  await settle()

  expect(mocks.prompt).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole("alert")).toBeNull()
})
