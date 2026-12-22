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

describe("a refund with no payment chosen", () => {
  it("asks for the payment first, over the amount below it", async () => {
    render(<CreateRefundForm order={order} />, { wrapper: MemoryRouter })

    fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

    expect(await screen.findByText("orders.payment.selectPaymentRequired")).toBeTruthy()
    // Past the form library's own timer, which goes to the amount.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
    expect(refund).not.toHaveBeenCalled()
  })
})
