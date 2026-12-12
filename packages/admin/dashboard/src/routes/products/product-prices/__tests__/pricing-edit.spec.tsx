// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PricingEdit } from "../pricing-edit"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { regionOrCurrency?: string }) =>
      opts?.regionOrCurrency ? `Price ${opts.regionOrCurrency}` : key,
  }),
}))

let grid:
  | {
      columns: { id?: string; meta?: { hiddenByDefault?: boolean } }[]
      isLoading?: boolean
    }
  | undefined

vi.mock("../../../../components/data-grid", async (importOriginal) => {
  const actual = await importOriginal<any>()
  const DataGrid = Object.assign((props: any) => {
    grid = props
    return null
  }, actual.DataGrid)
  return { ...actual, DataGrid }
})

vi.mock("../../../../components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: Pass,
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({
      handleSuccess: vi.fn(),
      setCloseOnEscape: vi.fn(),
    }),
  }
})

const mutateAsync = vi.fn()

vi.mock("../../../../hooks/api/products", () => ({
  useUpdateProductVariantsBatch: () => ({ mutateAsync, isPending: false }),
}))

const uruguay = { id: "reg_uy", name: "Uruguay", currency_code: "uyu" }
let regions: any[] = [uruguay]

vi.mock("../../../../hooks/api/regions", () => ({
  useRegions: () => ({ regions }),
}))

const uyuStore = { supported_currencies: [{ currency_code: "uyu" }] }
let store: any = uyuStore

vi.mock("../../../../hooks/api/store", () => ({
  useStore: () => ({ store }),
}))

vi.mock("../../../../hooks/api/price-preferences", () => ({
  usePricePreferences: () => ({ price_preferences: [] }),
}))

beforeEach(() => {
  mutateAsync.mockReset()
  regions = [uruguay]
  store = uyuStore
})

afterEach(() => {
  cleanup()
  grid = undefined
})

const currencyPrice = {
  id: "price_uyu",
  currency_code: "uyu",
  amount: 1000,
  rules: {},
}
const regionPrice = {
  id: "price_reg_uy",
  currency_code: "uyu",
  amount: 1000,
  rules: { region_id: "reg_uy" },
}

const product = (prices: any[]) =>
  ({
    id: "prod_1",
    variants: [{ id: "variant_1", title: "Default variant", prices }],
  }) as any

const priceColumns = () =>
  (grid?.columns ?? [])
    .filter((c) => !c.meta?.hiddenByDefault)
    .map((c) => c.id)
    .filter((id) => /^(currency|region)_prices\./.test(id ?? ""))

const save = async () => {
  fireEvent.click(screen.getByText("actions.save"))
  await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
  return mutateAsync.mock.calls[0][0]
}

describe("product › Edit prices", () => {
  it("waits for the store before drawing the grid, so no region column flashes in", () => {
    store = undefined
    render(<PricingEdit product={product([currencyPrice])} />)

    expect(grid?.isLoading).toBe(true)
  })

  it("hides the region column the currency column covers and saves the currency price as before", async () => {
    render(<PricingEdit product={product([currencyPrice])} />)

    expect(priceColumns()).toEqual(["currency_prices.uyu"])
    expect(await save()).toEqual([
      {
        id: "variant_1",
        prices: [{ id: "price_uyu", currency_code: "uyu", amount: 1000 }],
      },
    ])
  })

  it("shows a saved region price, even one equal to the currency price, and keeps it on save", async () => {
    render(<PricingEdit product={product([currencyPrice, regionPrice])} />)

    expect(priceColumns()).toEqual([
      "currency_prices.uyu",
      "region_prices.reg_uy",
    ])
    expect(await save()).toEqual([
      {
        id: "variant_1",
        prices: [
          { id: "price_uyu", currency_code: "uyu", amount: 1000 },
          {
            id: "price_reg_uy",
            currency_code: "uyu",
            amount: 1000,
            rules: { region_id: "reg_uy" },
          },
        ],
      },
    ])
  })
})
