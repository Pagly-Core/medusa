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

const mocks = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  g.__BACKEND_URL__ = "http://localhost:9000"
  g.__AUTH_TYPE__ = "session"
  g.__JWT_TOKEN_STORAGE_KEY__ = ""
  g.__STOREFRONT_URL__ = ""
  // The price type's radio group measures itself; jsdom has no ResizeObserver.
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  return {
    update: vi.fn(
      async (
        _body: unknown,
        opts?: {
          onSuccess?: (r: unknown) => void
          onError?: (e: Error) => void
        }
      ) => {
        opts?.onSuccess?.({ shipping_option: { name: "Envío a domicilio" } })
        return {}
      }
    ),
    handleSuccess: vi.fn(),
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: "es" },
  }),
}))

vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  toast: { success: vi.fn(), error: vi.fn() },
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
    useRouteModal: () => ({ handleSuccess: mocks.handleSuccess }),
  }
})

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

vi.mock("../../../../hooks/api/shipping-options", () => ({
  useUpdateShippingOptions: () => ({
    mutateAsync: mocks.update,
    isPending: false,
  }),
}))

import { TooltipProvider } from "@medusajs/ui"

import { FulfillmentSetType } from "../../common/constants"
import { EditShippingOptionForm } from "../components/edit-region-form"

afterEach(() => {
  cleanup()
  mocks.update.mockClear()
  mocks.handleSuccess.mockClear()
})

const FIELDS = "stockLocations.shippingOptions.fields.delivery"

const option = (metadata: Record<string, unknown> | null, isReturn = false) =>
  ({
    id: "so_home",
    name: "Envío a domicilio",
    price_type: "flat",
    shipping_profile_id: "sp_default",
    provider_id: "manual_manual",
    type: { id: "sotype_standard" },
    data: { id: "manual-fulfillment" },
    metadata,
    rules: [
      {
        id: "rule_return",
        attribute: "is_return",
        operator: "eq",
        value: isReturn ? "true" : "false",
      },
      {
        id: "rule_store",
        attribute: "enabled_in_store",
        operator: "eq",
        value: "true",
      },
    ],
  } as any)

const renderForm = (
  metadata: Record<string, unknown> | null,
  isReturn = false
) =>
  render(
    <TooltipProvider>
      <EditShippingOptionForm
        locationId="sloc_1"
        shippingOption={option(metadata, isReturn)}
        type={FulfillmentSetType.Shipping}
      />
    </TooltipProvider>
  )

const first = () => screen.getByLabelText(`${FIELDS}.from`) as HTMLInputElement
const last = () => screen.getByLabelText(`${FIELDS}.until`) as HTMLInputElement
const cutoff = () =>
  screen.getByLabelText(`${FIELDS}.cutoff`) as HTMLInputElement

const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } })

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

const sent = () =>
  mocks.update.mock.calls[0]?.[0] as
    | { metadata?: Record<string, unknown> }
    | undefined

/**
 * Pagly: an option's "Tiempo de entrega", the business days it takes and the
 * time to order by, which the checkout turns into days ("Llega el miércoles").
 */
describe("the delivery time of a shipping option, in its edit drawer", () => {
  it("starts from the estimate the option keeps", () => {
    renderForm({ delivery: { min_days: 1, max_days: 3, cutoff: "14:00" } })

    expect(screen.getByText(`${FIELDS}.label`)).toBeTruthy()
    expect(first().value).toBe("1")
    expect(last().value).toBe("3")
    expect(cutoff().value).toBe("14:00")
  })

  it("saves the estimate into the option's metadata, leaving its other keys to the merge", async () => {
    renderForm({ color: "red" })

    type(first(), "2")
    type(last(), "4")
    type(cutoff(), "13:30")
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(sent()?.metadata).toEqual({
      delivery: { min_days: 2, max_days: 4, cutoff: "13:30" },
    })
  })

  it("removes the estimate when the days are cleared", async () => {
    renderForm({ delivery: { min_days: 1, max_days: 3 } })

    type(first(), "")
    type(last(), "")
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(sent()?.metadata).toEqual({ delivery: "" })
  })

  it("won't save a last day before the first, and says so under it", async () => {
    renderForm(null)

    type(first(), "3")
    type(last(), "1")
    save()

    expect(await screen.findByText(`${FIELDS}.errors.order`)).toBeTruthy()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  // Pagly code review: an estimate the form couldn't read was removed by a rename.
  it("leaves the estimate alone when a save changes only other fields", async () => {
    renderForm({ delivery: { min_days: 1, max_days: 3, cutoff: "9:00" } })

    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(sent()?.metadata).toBeUndefined()
  })

  it("won't save an hour typed without its minutes", async () => {
    renderForm(null)

    type(first(), "1")
    type(cutoff(), "14")
    save()

    expect(await screen.findByText(`${FIELDS}.errors.cutoff`)).toBeTruthy()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("drops the order error once either day is put right", async () => {
    renderForm(null)

    type(first(), "5")
    type(last(), "3")
    save()
    expect(await screen.findByText(`${FIELDS}.errors.order`)).toBeTruthy()

    type(first(), "2")

    await waitFor(() =>
      expect(screen.queryByText(`${FIELDS}.errors.order`)).toBeNull()
    )
  })

  it("isn't asked for a return option, and a save leaves its metadata alone", async () => {
    renderForm({ delivery: { min_days: 1, max_days: 3 } }, true)

    expect(screen.queryByText(`${FIELDS}.label`)).toBeNull()
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(sent()?.metadata).toBeUndefined()
  })
})

describe("Saturday delivery, in the edit drawer", () => {
  const saturday = () =>
    screen.getByRole("switch", { name: `${FIELDS}.saturday` })

  it("starts as the option keeps it", () => {
    renderForm({ delivery: { min_days: 1, max_days: 2, saturday: true } })

    expect(saturday().getAttribute("aria-checked")).toBe("true")
  })

  it("saves the switch into the estimate", async () => {
    renderForm({ delivery: { min_days: 1, max_days: 2 } })

    fireEvent.click(saturday())
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
    expect(sent()?.metadata).toEqual({
      delivery: { min_days: 1, max_days: 2, saturday: true },
    })
  })
})
