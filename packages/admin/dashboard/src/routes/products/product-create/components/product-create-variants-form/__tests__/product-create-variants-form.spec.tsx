// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { useForm } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ProductCreateVariantsForm } from "../product-create-variants-form"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { regionOrCurrency?: string }) =>
      opts?.regionOrCurrency ? `Price ${opts.regionOrCurrency}` : key,
  }),
}))

let grid:
  | { columns: { id?: string; meta?: { hiddenByDefault?: boolean } }[] }
  | undefined

vi.mock("../../../../../../components/data-grid", async (importOriginal) => {
  const actual = await importOriginal<any>()
  const DataGrid = Object.assign((props: any) => {
    grid = props
    return null
  }, actual.DataGrid)
  return { ...actual, DataGrid }
})

vi.mock("../../../../../../components/modals", () => ({
  useRouteModal: () => ({ setCloseOnEscape: vi.fn() }),
}))

afterEach(() => {
  cleanup()
  grid = undefined
})

const uruguay = { id: "reg_uy", name: "Uruguay", currency_code: "uyu" }
const argentina = { id: "reg_ar", name: "Argentina", currency_code: "ars" }

const Harness = ({
  regions,
  prices = {},
}: {
  regions: any[]
  prices?: Record<string, string | number>
}) => {
  const form = useForm<any>({
    defaultValues: {
      options: [{ title: "Default option", values: ["Default option value"] }],
      variants: [
        {
          should_create: true,
          title: "Default variant",
          options: {},
          prices,
        },
      ],
    },
  })

  return (
    <ProductCreateVariantsForm
      form={form}
      regions={regions}
      store={{ supported_currencies: [{ currency_code: "uyu" }] } as any}
      pricePreferences={[]}
    />
  )
}

const allPriceColumns = () =>
  (grid?.columns ?? [])
    .map((c) => c.id)
    .filter((id) => /^(currency|region)_prices\./.test(id ?? ""))

// The columns the grid shows when it opens; the others start hidden and the
// View menu can show them.
const priceColumns = () =>
  (grid?.columns ?? [])
    .filter((c) => !c.meta?.hiddenByDefault)
    .map((c) => c.id)
    .filter((id) => /^(currency|region)_prices\./.test(id ?? ""))

describe("product create › Variants price columns", () => {
  it("shows one price column when the store sells in one currency to one region", () => {
    render(<Harness regions={[uruguay]} />)

    expect(priceColumns()).toEqual(["currency_prices.uyu"])
  })

  it("keeps the covered region column in the grid, hidden, so View can show it", () => {
    render(<Harness regions={[uruguay]} />)

    expect(allPriceColumns()).toEqual([
      "currency_prices.uyu",
      "region_prices.reg_uy",
    ])
  })

  it("keeps a column for a region whose currency has no column", () => {
    render(<Harness regions={[uruguay, argentina]} />)

    expect(priceColumns()).toEqual([
      "currency_prices.uyu",
      "region_prices.reg_ar",
    ])
  })

  it("keeps a region column that already holds a price", () => {
    render(<Harness regions={[uruguay]} prices={{ uyu: 100, reg_uy: 100 }} />)

    expect(priceColumns()).toEqual([
      "currency_prices.uyu",
      "region_prices.reg_uy",
    ])
  })
})
