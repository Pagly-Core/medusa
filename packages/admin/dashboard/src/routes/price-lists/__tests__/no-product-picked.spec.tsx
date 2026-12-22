// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react"
import { useForm, type UseFormReturn } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Pagly: Continue with no product picked did nothing, without a word, in both
 * price list forms: the step says it now, until one is picked.
 */
const picker = vi.hoisted(() => ({ pick: (_: Record<string, boolean>) => {} }))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("../../../hooks/api/products", () => ({ useProducts: () => ({ products: [], count: 0 }) }))
vi.mock("../../../hooks/table/columns/use-product-table-columns", () => ({ useProductTableColumns: () => [] }))
vi.mock("../../../hooks/table/filters/use-product-table-filters", () => ({ useProductTableFilters: () => [] }))
vi.mock("../../../hooks/table/query/use-product-table-query", () => ({
  useProductTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("../../../hooks/use-data-table", () => ({
  useDataTable: ({ rowSelection }: any) => {
    picker.pick = rowSelection.updater
    return { table: {} }
  },
}))
vi.mock("../../../components/table/data-table", () => ({ _DataTable: () => null }))

import { PriceListProductsForm } from "../price-list-create/components/price-list-create-form/price-list-products-form"
import { PriceListPricesAddProductIdsForm } from "../price-list-prices-add/components/price-list-prices-add-form/price-list-prices-add-product-ids-form"

afterEach(cleanup)

describe.each([
  ["a new price list", (form: UseFormReturn<any>) => <PriceListProductsForm form={form} />],
  [
    "products added to one",
    (form: UseFormReturn<any>) => (
      <PriceListPricesAddProductIdsForm form={form} priceList={{ prices: [] } as any} />
    ),
  ],
])("the products of %s", (_, step) => {
  it("say to pick one, until there is one", () => {
    let form!: UseFormReturn<any>
    const Page = () => {
      form = useForm({ defaultValues: { product_ids: [], products: {} } })
      return step(form)
    }
    render(<Page />)
    expect(screen.queryByRole("alert")).toBeNull()

    act(() => form.setError("product_ids", { type: "too_small", message: "Elegí uno" }))
    expect(screen.getByRole("alert").textContent).toContain("Elegí uno")

    act(() => picker.pick({ prod_1: true }))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(form.getValues("product_ids")).toEqual([{ id: "prod_1" }])
  })
})
