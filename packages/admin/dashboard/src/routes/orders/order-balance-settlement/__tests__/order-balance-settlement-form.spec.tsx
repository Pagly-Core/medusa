// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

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
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("../../../../hooks/api", () => ({
  useRefundPayment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateOrderCreditLine: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

import { OrderBalanceSettlementForm } from "../components/order-balance-settlement-form"

Element.prototype.scrollIntoView = vi.fn()
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const order = {
  id: "order_1",
  currency_code: "uyu",
  summary: { pending_difference: 0 },
  customer: { has_account: true },
  payment_collections: [
    {
      payments: ["pp_system_default", "pp_pagly_pagly"].map((provider_id, index) => ({
        id: `pay_${index}`,
        amount: 500,
        currency_code: "uyu",
        provider_id,
      })),
    },
  ],
} as any

afterEach(cleanup)

// Pagly: the select said "System (DEFAULT)" of a payment recorded by hand,
// which the order itself calls "Pago manual".
describe("the payment to settle with", () => {
  it("reads as the order's payment does", async () => {
    render(<OrderBalanceSettlementForm order={order} />, { wrapper: MemoryRouter })

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })

    const options = (await screen.findAllByRole("option")).map((option) => option.textContent)
    expect(options).toEqual([
      expect.stringContaining("orders.payment.manualProvider"),
      expect.stringContaining("Pagly"),
    ])
    expect(options.join()).not.toMatch(/system|default/i)
  })
})
