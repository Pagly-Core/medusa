// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

const refund = vi.hoisted(() => vi.fn())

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
  useRefundPayment: () => ({ mutateAsync: refund, isPending: false }),
}))
vi.mock("../../../../hooks/use-document-direction", () => ({ useDocumentDirection: () => "ltr" }))
vi.mock("../../../../lib/format-provider.ts", () => ({ formatProvider: (id: string) => id }))

import { CreateRefundForm } from "../components/create-refund-form"

const order = {
  id: "order_1",
  currency_code: "uyu",
  summary: { pending_difference: 0 },
  payment_collections: [{ payments: [{ id: "pay_1", amount: 500, currency_code: "uyu", provider_id: "x" }] }],
} as any

afterEach(cleanup)

// Pagly: the select said "System (DEFAULT)" of a payment recorded by hand,
// which the order itself calls "Pago manual".
describe("the payment to refund", () => {
  it("reads as the order's payment does", async () => {
    Element.prototype.scrollIntoView = vi.fn()
    const paid = {
      ...order,
      payment_collections: [
        {
          payments: ["pp_system_default", "pp_pagly_pagly"].map(
            (provider_id, index) => ({
              ...order.payment_collections[0].payments[0],
              id: `pay_${index}`,
              provider_id,
            })
          ),
        },
      ],
    }
    render(<CreateRefundForm order={paid} />, { wrapper: MemoryRouter })

    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" })

    const options = (await screen.findAllByRole("option")).map((option) => option.textContent)
    expect(options).toEqual([
      expect.stringContaining("orders.payment.manualProvider"),
      expect.stringContaining("pp_pagly_pagly"),
    ])
    expect(options.join()).not.toContain("pp_system_default")
  })
})

describe("a payment that bought a gift card already spent", () => {
  const show = (amount: number) =>
    render(
      <CreateRefundForm
        order={order}
        gives={{
          back: amount
            ? [{ to: "payment", amount, payment_id: "pay_1", brand: null, last4: null }]
            : [],
          kept: 500 - amount,
          cards: [{ orders: [{ number: "1023" }] }],
        }}
      />,
      {
        wrapper: ({ children }) => (
          <MemoryRouter initialEntries={["/?paymentId=pay_1"]}>{children}</MemoryRouter>
        ),
      }
    )

  it("offers only what the card has left, and says why", () => {
    show(300)
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toMatch(/^300/)
    expect(screen.getByText("orders.cancelGives.keptOn")).toBeTruthy()
  })

  it("offers nothing where it has nothing left", () => {
    show(0)
    expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe("")
  })
})

describe("a refund with no payment chosen", () => {
  it("asks for the payment first, over the amount below it", async () => {
    render(<CreateRefundForm order={order} />, { wrapper: MemoryRouter })

    fireEvent.click(screen.getByRole("button", { name: /^orders\.payment\.refund(Amount|Action)$/ }))

    expect(await screen.findByText("orders.payment.selectPaymentRequired")).toBeTruthy()
    // Past the form library's own timer, which goes to the amount.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
    expect(refund).not.toHaveBeenCalled()
  })
})
