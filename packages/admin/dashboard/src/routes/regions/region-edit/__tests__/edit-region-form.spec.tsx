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

/**
 * Pagly: a store owns its currency's price preference (UYU prices include
 * IVA) and sees no region row. The edit form read the region row alone, so a
 * Uruguay region opened as "not tax inclusive", and saving it wrote a false
 * region row over what the store's prices are (F-258, after
 * Pagly-Core/medusa#160 fixed the detail page and the price editors).
 */

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  preferenceQueries: [] as unknown[],
  preferences: [] as unknown[],
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("../../../../lib/client/index.ts", () => ({ sdk: {} }))

vi.mock("../../../../components/modals/index.ts", async () => {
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
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})

vi.mock("../../../../components/inputs/combobox", () => ({
  Combobox: () => null,
}))

vi.mock("../../../../hooks/use-combobox-data.tsx", () => ({
  useComboboxData: () => ({ options: [], fetchNextPage: vi.fn() }),
}))

// One file, imported as ".../regions" by the route and ".../regions.tsx" by the form.
vi.mock("../../../../hooks/api/regions.tsx", () => ({
  useUpdateRegion: () => ({ mutateAsync: mocks.update, isPending: false }),
  useRegion: () => ({ region: uruguay, isPending: false, isError: false }),
}))

vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({
    store: { supported_currencies: [{ currency_code: "uyu" }] },
    isPending: false,
    isError: false,
  }),
}))

vi.mock("../../../../hooks/api/price-preferences", () => ({
  usePricePreferences: (query: unknown) => {
    mocks.preferenceQueries.push(query)
    return { price_preferences: mocks.preferences, isPending: false, isError: false }
  },
}))

vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useParams: () => ({ id: "reg_uy" }),
}))

import { EditRegionForm } from "../components/edit-region-form"
import { RegionEdit } from "../region-edit"

const uruguay = {
  id: "reg_uy",
  name: "Uruguay",
  currency_code: "uyu",
  automatic_taxes: true,
  payment_providers: [],
} as any

const row = (attribute: string, value: string, is_tax_inclusive: boolean) =>
  ({ id: `${attribute}-${value}`, attribute, value, is_tax_inclusive }) as any

const taxSwitch = () =>
  screen.getAllByRole("switch")[1] as HTMLButtonElement

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "actions.save" }))

afterEach(() => {
  cleanup()
  mocks.update.mockReset()
  mocks.preferenceQueries = []
  mocks.preferences = []
})

describe("editing a region whose store owns the currency's price preference", () => {
  const currencyOnly = [row("currency_code", "usd", false), row("currency_code", "uyu", true)]

  it("opens tax inclusive like its currency", () => {
    render(
      <EditRegionForm region={uruguay} currencies={[]} pricePreferences={currencyOnly} />
    )

    expect(taxSwitch().getAttribute("aria-checked")).toBe("true")
  })

  it("writes no region row when the switch was left alone", async () => {
    render(
      <EditRegionForm region={uruguay} currencies={[]} pricePreferences={currencyOnly} />
    )

    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalled())
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty("is_tax_inclusive")
  })

  it("writes the region row when the merchant changes the switch", async () => {
    render(
      <EditRegionForm region={uruguay} currencies={[]} pricePreferences={currencyOnly} />
    )

    fireEvent.click(taxSwitch())
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalled())
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ is_tax_inclusive: false })
  })

  it("keeps the region's own row first, and saves it as it reads", async () => {
    render(
      <EditRegionForm
        region={uruguay}
        currencies={[]}
        pricePreferences={[...currencyOnly, row("region_id", "reg_uy", false)]}
      />
    )

    expect(taxSwitch().getAttribute("aria-checked")).toBe("false")
    save()

    await waitFor(() => expect(mocks.update).toHaveBeenCalled())
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ is_tax_inclusive: false })
  })

  it("asks for the currency's row too, not the region's alone", () => {
    mocks.preferences = currencyOnly
    render(<RegionEdit />)

    expect(mocks.preferenceQueries.at(-1)).toEqual({
      attribute: ["region_id", "currency_code"],
      value: ["reg_uy", "uyu"],
    })
    expect(taxSwitch().getAttribute("aria-checked")).toBe("true")
  })
})
