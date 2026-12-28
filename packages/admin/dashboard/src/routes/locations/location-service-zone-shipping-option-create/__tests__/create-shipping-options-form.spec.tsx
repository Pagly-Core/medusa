// @vitest-environment jsdom
import { asUnread } from "@medusajs/ui"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { UseFormReturn } from "react-hook-form"
import { afterEach, expect, it, vi } from "vitest"

const create = vi.hoisted(() => vi.fn())
const shown = vi.hoisted(() => ({ form: undefined as any }))

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>

  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: ({ form, children }: { form: any; children?: ReactNode }) => (
        <FormProvider {...form}>{children}</FormProvider>
      ),
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("../../../../hooks/api", () => ({
  useFulfillmentProviderOptions: () => ({}),
}))
vi.mock("../../../../hooks/api/shipping-options", () => ({
  useCreateShippingOptions: () => ({ mutateAsync: create, isPending: false }),
}))
vi.mock("../../../../hooks/use-document-direction", () => ({
  useDocumentDirection: () => "ltr",
}))
vi.mock(
  "../components/create-shipping-options-form/create-shipping-option-details-form",
  () => ({
    CreateShippingOptionDetailsForm: ({ form }: { form: UseFormReturn }) => {
      shown.form = form
      return null
    },
  })
)
vi.mock(
  "../components/create-shipping-options-form/create-shipping-options-prices-form",
  () => ({ CreateShippingOptionsPricesForm: () => <input aria-label="cell" /> })
)

import { CreateShippingOptionsForm } from "../components/create-shipping-options-form/create-shipping-options-form"

afterEach(cleanup)

it("saves no price it couldn't read, by Ctrl+Enter too", async () => {
  render(
    <CreateShippingOptionsForm
      zone={{ id: "zone_1" } as any}
      locationId="loc_1"
      type={"shipping" as any}
    />
  )
  act(() => {
    for (const [name, value] of Object.entries({
      name: "Envío",
      shipping_profile_id: "sp_1",
      provider_id: "manual",
      fulfillment_option_id: "fo_1",
      shipping_option_type_id: "type_1",
      currency_prices: { uyu: asUnread("abc") },
    })) {
      shown.form.setValue(name, value)
    }
  })
  fireEvent.click(screen.getByText("actions.continue"))
  const cell = await screen.findByLabelText("cell")

  fireEvent.keyDown(cell, { key: "Enter", ctrlKey: true })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(create).not.toHaveBeenCalled()

  act(() => shown.form.setValue("currency_prices", { uyu: "1000" }))
  fireEvent.keyDown(cell, { key: "Enter", ctrlKey: true })
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
  expect(create.mock.calls[0][0].prices).toEqual([
    { currency_code: "uyu", amount: 1000 },
  ])
})
