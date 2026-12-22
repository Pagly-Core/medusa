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
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: a fulfillment of items that don't ship (a workshop, a class) needs a
 * location and nothing else. The form asked for a shipping method anyway: the
 * merchant had to pick one, a carrier's would buy a label, and a store with no
 * options couldn't fulfil such an order from it. On a mixed order it also
 * sent the order's carrier option with the lines that don't ship. The server
 * takes no option for those since Pagly-Core/medusa#158 (F-274).
 */

// The notification switch measures itself with ResizeObserver, which jsdom lacks.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  handleSuccess: vi.fn(),
  initialOption: undefined as any,
  askedOption: undefined as string | undefined,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../lib/client", () => ({ sdk: {} }))

vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Header: () => null,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: mocks.handleSuccess }),
  }
})

// A plain input per picker, named after its field.
vi.mock("../../../../components/inputs/combobox", () => ({
  Combobox: ({ name, value, onChange }: any) => (
    <input
      aria-label={name}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}))

vi.mock("../../../../hooks/use-combobox-data", () => ({
  useComboboxData: ({ queryKey }: { queryKey: unknown[] }) => ({
    options:
      queryKey[0] === "stock_locations"
        ? [{ label: "Depósito", value: "sloc_1" }]
        : [
            {
              label: "Correo",
              value: "so_carrier",
              shippingOption: { id: "so_carrier", shipping_profile_id: "sp_1" },
            },
          ],
    searchValue: "",
    onSearchValueChange: vi.fn(),
    fetchNextPage: vi.fn(),
    disabled: false,
  }),
}))

vi.mock("../../../../hooks/api/orders", () => ({
  useCreateOrderFulfillment: () => ({
    mutateAsync: mocks.create,
    isPending: false,
  }),
}))

vi.mock("../../../../hooks/api", () => ({
  shippingOptionsQueryKeys: { list: () => ["shipping_options"] },
  useReservationItems: () => ({ reservations: [] }),
  useShippingOption: (id: string) => {
    mocks.askedOption = id
    return { shipping_option: mocks.initialOption }
  },
}))

vi.mock(
  "../components/order-create-fulfillment-form/order-create-fulfillment-item",
  async () => {
    const { Controller } = await import("react-hook-form")

    // A plain quantity per line, which can send one at most.
    return {
      OrderCreateFulfillmentItem: ({ item, form, limits }: any) => {
        limits.current[item.id] = 1
        const { error } = form.getFieldState(`quantity.${item.id}`)

        return (
          <>
            <Controller
              control={form.control}
              name={`quantity.${item.id}`}
              render={({ field }) => (
                <input
                  {...field}
                  aria-label={item.id}
                  onChange={(e) => field.onChange(Number(e.target.value))}
                />
              )}
            />
            {error?.message}
          </>
        )
      },
    }
  }
)

import { OrderCreateFulfillmentForm } from "../components/order-create-fulfillment-form"

const item = (id: string, requires_shipping: boolean) => ({
  id,
  requires_shipping,
  quantity: 1,
  detail: { fulfilled_quantity: 0 },
  variant: { product: { shipping_profile: requires_shipping ? { id: "sp_1" } : null } },
})

const carrier = {
  id: "so_carrier",
  service_zone: { fulfillment_set: { location: { id: "sloc_1" } } },
}

const create = () =>
  fireEvent.click(screen.getByRole("button", { name: "orders.fulfillment.create" }))

afterEach(() => {
  cleanup()
  mocks.create.mockReset()
  mocks.handleSuccess.mockReset()
  mocks.initialOption = undefined
})

describe("once the preparation is made", () => {
  // Buying its label can take 20 seconds: whoever left stays where they went.
  it.each([
    ["goes back to the order", false],
    ["doesn't move whoever has left already", true],
  ])("%s", async (_, left) => {
    let answer = () => {}
    mocks.create.mockImplementation(
      () => new Promise<void>((resolve) => (answer = resolve))
    )
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("taller", false)],
      shipping_methods: [],
    } as any
    const { unmount } = render(
      <OrderCreateFulfillmentForm order={order} requiresShipping={false} />
    )
    fireEvent.change(screen.getByLabelText("location_id"), {
      target: { value: "sloc_1" },
    })
    create()
    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    if (left) {
      unmount()
    }
    await act(async () => answer())

    expect(mocks.handleSuccess.mock.calls).toEqual(left ? [] : [["/orders/order_1"]])
  })
})

describe("fulfilling items that don't ship", () => {
  it("asks for a location only, and sends no shipping option", async () => {
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("taller", false)],
      shipping_methods: [],
    } as any

    render(<OrderCreateFulfillmentForm order={order} requiresShipping={false} />)

    expect(screen.queryByLabelText("shipping_option_id")).toBeNull()
    fireEvent.change(screen.getByLabelText("location_id"), {
      target: { value: "sloc_1" },
    })
    create()

    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    const payload = mocks.create.mock.calls[0][0]
    expect(payload).toMatchObject({
      location_id: "sloc_1",
      items: [{ id: "taller", quantity: 1 }],
    })
    expect(payload.shipping_option_id).toBeUndefined()
  })

  it("never lends the order's carrier option to the lines that don't ship of a mixed order", async () => {
    mocks.initialOption = carrier
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("taza", true), item("taller", false)],
      shipping_methods: [{ shipping_option_id: "so_carrier" }],
    } as any

    render(<OrderCreateFulfillmentForm order={order} requiresShipping={false} />)

    await waitFor(() =>
      expect((screen.getByLabelText("location_id") as HTMLInputElement).value).toBe(
        "sloc_1"
      )
    )
    create()

    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    const payload = mocks.create.mock.calls[0][0]
    expect(payload.items).toEqual([{ id: "taller", quantity: 1 }])
    expect(payload.shipping_option_id).toBeUndefined()
  })
})

describe("fulfilling items that ship", () => {
  it("starts from the method that ships the order, never a return's, with no warning about another one", async () => {
    mocks.initialOption = carrier
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("taza", true)],
      // As the API sends them after an exchange: the return's comes first.
      shipping_methods: [
        {
          shipping_option_id: "so_return",
          created_at: "2026-12-21T10:00:01.000Z",
          detail: { return_id: "ret_1", exchange_id: "exc_1" },
        },
        {
          shipping_option_id: "so_carrier",
          created_at: "2026-12-21T10:00:00.000Z",
          detail: { return_id: null },
        },
      ],
    } as any

    render(<OrderCreateFulfillmentForm order={order} requiresShipping />)

    expect(mocks.askedOption).toBe("so_carrier")
    await waitFor(() =>
      expect(
        (screen.getByLabelText("shipping_option_id") as HTMLInputElement).value
      ).toBe("so_carrier")
    )
    expect(
      screen.queryByText("orders.fulfillment.differentOptionSelected")
    ).toBeNull()

    fireEvent.change(screen.getByLabelText("shipping_option_id"), {
      target: { value: "so_other" },
    })
    expect(
      screen.getByText("orders.fulfillment.differentOptionSelected")
    ).toBeTruthy()
  })

  it("says everything it lacks at once", async () => {
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("taza", true)],
      shipping_methods: [],
    } as any

    render(<OrderCreateFulfillmentForm order={order} requiresShipping />)
    create()

    expect(
      await screen.findByText("orders.fulfillment.error.noLocation")
    ).toBeTruthy()
    expect(
      screen.getByText("orders.fulfillment.error.noShippingOption")
    ).toBeTruthy()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it("sends no quantity past the most a line can send, and goes back to it", async () => {
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("clase", false)],
      shipping_methods: [],
    } as any

    render(
      <OrderCreateFulfillmentForm order={order} requiresShipping={false} />
    )
    fireEvent.change(screen.getByLabelText("location_id"), {
      target: { value: "sloc_1" },
    })
    fireEvent.change(screen.getByLabelText("clase"), {
      target: { value: "99" },
    })
    create()

    expect(
      await screen.findByText("orders.fulfillment.error.wrongQuantity")
    ).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText("clase"))
    expect(mocks.create).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("clase"), {
      target: { value: "1" },
    })
    create()
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
  })

  it("asks for a quantity when every line is at 0, until any has one, and sends nothing", async () => {
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("clase", false), item("taller", false)],
      shipping_methods: [],
    } as any

    render(
      <OrderCreateFulfillmentForm order={order} requiresShipping={false} />
    )
    fireEvent.change(screen.getByLabelText("location_id"), {
      target: { value: "sloc_1" },
    })
    for (const line of ["clase", "taller"]) {
      fireEvent.change(screen.getByLabelText(line), { target: { value: "0" } })
    }
    create()

    expect(
      await screen.findByText("orders.fulfillment.error.noQuantity")
    ).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText("clase"))
    expect(mocks.create).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("taller"), {
      target: { value: "1" },
    })
    await waitFor(() =>
      expect(screen.queryByText("orders.fulfillment.error.noQuantity")).toBeNull()
    )
  })

  it("still needs a shipping option", async () => {
    const order = {
      id: "order_1",
      currency_code: "uyu",
      items: [item("taza", true)],
      shipping_methods: [],
    } as any

    render(<OrderCreateFulfillmentForm order={order} requiresShipping />)

    fireEvent.change(screen.getByLabelText("location_id"), {
      target: { value: "sloc_1" },
    })
    create()
    expect(
      await screen.findByText("orders.fulfillment.error.noShippingOption")
    ).toBeTruthy()
    expect(mocks.create).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText("shipping_option_id"), {
      target: { value: "so_carrier" },
    })
    create()

    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      location_id: "sloc_1",
      shipping_option_id: "so_carrier",
      items: [{ id: "taza", quantity: 1 }],
    })
  })
})
