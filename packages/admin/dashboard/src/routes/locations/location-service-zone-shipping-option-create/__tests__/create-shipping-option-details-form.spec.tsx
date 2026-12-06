// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { useForm } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  g.__STOREFRONT_URL__ = ""
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "es" } }),
}))

vi.mock("../../../../components/inputs/combobox", () => ({
  Combobox: () => <input readOnly />,
}))

vi.mock("../../../../hooks/use-combobox-data", () => ({
  useComboboxData: () => ({
    options: [],
    searchValue: "",
    onSearchValueChange: vi.fn(),
    disabled: false,
  }),
}))

import { TooltipProvider } from "@medusajs/ui"

import { Form } from "../../../../components/common/form"
import { FulfillmentSetType } from "../../common/constants"
import { CreateShippingOptionDetailsForm } from "../components/create-shipping-options-form/create-shipping-option-details-form"

afterEach(cleanup)

const FIELDS = "stockLocations.shippingOptions.fields.delivery"

const Details = ({
  isReturn = false,
  type = FulfillmentSetType.Shipping,
}: {
  isReturn?: boolean
  type?: FulfillmentSetType
}) => {
  const form = useForm<any>({
    defaultValues: {
      delivery_min_days: "",
      delivery_max_days: "",
      delivery_cutoff: "",
      delivery_saturday: false,
    },
  })
  return (
    <TooltipProvider>
      <Form {...form}>
        <CreateShippingOptionDetailsForm
          form={form}
          isReturn={isReturn}
          zone={{ id: "serzo_1", name: "Montevideo" } as any}
          locationId="sloc_1"
          fulfillmentProviderOptions={[]}
          type={type}
        />
      </Form>
    </TooltipProvider>
  )
}

/** Pagly: a new shipping or pickup option is asked its delivery time; a return option isn't. */
describe("the delivery time, when an option is created", () => {
  it("is asked for an option that ships", () => {
    render(<Details />)

    expect(screen.getByText(`${FIELDS}.label`)).toBeTruthy()
    expect(screen.getByLabelText(`${FIELDS}.from`)).toBeTruthy()
    expect(screen.getByLabelText(`${FIELDS}.until`)).toBeTruthy()
    expect(screen.getByLabelText(`${FIELDS}.cutoff`)).toBeTruthy()
    expect(
      (
        screen.getByRole("switch", {
          name: `${FIELDS}.saturday`,
        }) as HTMLElement
      ).getAttribute("aria-checked")
    ).toBe("false")
  })

  it("is asked for a pickup option, when it's ready", () => {
    render(<Details type={FulfillmentSetType.Pickup} />)

    expect(screen.getByLabelText(`${FIELDS}.from`)).toBeTruthy()
  })

  it("isn't asked for a return option", () => {
    render(<Details isReturn />)

    expect(screen.queryByText(`${FIELDS}.label`)).toBeNull()
  })
})
