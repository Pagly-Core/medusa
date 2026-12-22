// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CreateOrderTransferForm } from "../components/create-order-transfer-form"

/**
 * Pagly: the storefront plugin refuses POST /admin/orders/:id/transfer, since
 * the store has no page where a registered customer accepts an order. The form
 * only offers the transfer that works, to a guest's email.
 */

// Radix measures the radio group with ResizeObserver, which jsdom lacks.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const mocks = vi.hoisted(() => ({ request: vi.fn(), toGuest: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../components/utilities/i18n", () => ({
  i18n: { t: (key: string) => key },
}))

vi.mock("../../../../lib/client", () => ({ sdk: {} }))

vi.mock("../../../../components/modals", async () => {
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

// The customer picker watches its scroll with IntersectionObserver.
vi.mock("../../../../components/inputs/combobox", () => ({
  Combobox: () => null,
}))

vi.mock("../../../../hooks/use-combobox-data", () => ({
  useComboboxData: () => ({
    options: [],
    searchValue: "",
    onSearchValueChange: vi.fn(),
  }),
}))

vi.mock("../../../../hooks/api", () => ({
  useRequestTransferOrder: () => ({
    mutateAsync: mocks.request,
    isPending: false,
  }),
  useTransferOrderToGuest: () => ({
    mutateAsync: mocks.toGuest,
    isPending: false,
  }),
}))

const order = {
  id: "order_1",
  email: "ana@example.com",
  customer: {
    first_name: "Ana",
    last_name: "Suárez",
    email: "ana@example.com",
  },
} as any

const EMAIL = "customer@example.com"

afterEach(() => {
  cleanup()
  mocks.request.mockReset()
  mocks.toGuest.mockReset()
})

describe("transfer an order", () => {
  it("doesn't offer a registered customer as the new owner", () => {
    render(<CreateOrderTransferForm order={order} />)

    expect(screen.queryByText("orders.transfer.guest")).not.toBeNull()
    expect(screen.queryByText("orders.transfer.registered")).toBeNull()
  })

  it("says what is wrong with the email, and can be pressed again", async () => {
    render(<CreateOrderTransferForm order={order} />)

    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

    expect(await screen.findByText("validation.required")).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText(EMAIL), {
      target: { value: "ana" },
    })
    expect(await screen.findByText("validation.invalidEmail")).toBeTruthy()
    // The browser's own check would stop the press before the form's words.
    expect(
      screen.getByPlaceholderText<HTMLInputElement>(EMAIL).form!.checkValidity()
    ).toBe(true)
    expect(mocks.toGuest).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: "actions.save" }).hasAttribute("disabled")
    ).toBe(false)
  })

  it("opens on the guest's email and transfers to it", async () => {
    render(<CreateOrderTransferForm order={order} />)

    expect(screen.queryByPlaceholderText(EMAIL)).not.toBeNull()

    fireEvent.change(screen.getByPlaceholderText(EMAIL), {
      target: { value: "beto@example.com" },
    })
    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

    await waitFor(() =>
      expect(mocks.toGuest).toHaveBeenCalledWith({ email: "beto@example.com" })
    )
    expect(mocks.request).not.toHaveBeenCalled()
  })
})
