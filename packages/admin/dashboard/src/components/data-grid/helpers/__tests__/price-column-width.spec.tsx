// @vitest-environment jsdom
import { ColumnDef } from "@tanstack/react-table"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

import { createDataGridPriceColumns as shippingPrices } from "../../../../routes/locations/common/hooks/use-shipping-option-price-columns"
import { createDataGridPriceColumns } from "../create-data-grid-price-columns"

/**
 * What a price needs on a phone, where fields are 16px: "124.900,00" is 92px,
 * beside the cell's sides (32px), its symbol, its mark and its button (60px).
 */
const NEEDS = 92 + 32 + 60

const given = {
  currencies: ["uyu"],
  regions: [{ id: "reg_1", name: "Uruguay", currency_code: "uyu" }] as any,
  getFieldName: () => "price",
  t: ((key: string) => key) as any,
}

describe.each([
  ["products", createDataGridPriceColumns<any, any>(given)],
  ["shipping", shippingPrices<any, any>(given)],
] as [string, ColumnDef<any>[]][])("the price columns of %s", (_, columns) => {
  it("have room for a six-figure price", () => {
    expect(columns).toHaveLength(2)
    columns.forEach(({ size }) => {
      expect(size ?? 0).toBeGreaterThanOrEqual(NEEDS)
    })
  })
})
