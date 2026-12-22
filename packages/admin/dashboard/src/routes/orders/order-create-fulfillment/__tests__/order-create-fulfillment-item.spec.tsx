// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

const variant = vi.hoisted(() => ({ allow_backorder: false }))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("../../../../hooks/api/products", () => ({
  useProductVariant: () => ({
    variant: {
      ...variant,
      inventory_items: [{ inventory_item_id: "iitem_1", required_quantity: 1 }],
      inventory: [
        {
          id: "iitem_1",
          location_levels: [{ location_id: "sloc_1", available_quantity: 2, stocked_quantity: 2 }],
        },
      ],
    },
  }),
}))

import { OrderCreateFulfillmentItem } from "../components/order-create-fulfillment-form/order-create-fulfillment-item"

const most = () => {
  const limits = { current: {} as Record<string, number> }
  const Page = () => {
    const form = useForm({ defaultValues: { quantity: { line_1: 5 } } }) as any
    return (
      <FormProvider {...form}>
        <OrderCreateFulfillmentItem
          item={{ id: "line_1", title: "Taza", quantity: 5, detail: { fulfilled_quantity: 0 }, variant: {} } as any}
          form={form}
          locationId="sloc_1"
          reservations={[]}
          disabled={false}
          limits={limits}
        />
      </FormProvider>
    )
  }
  render(<Page />)
  return limits.current.line_1
}

afterEach(cleanup)

describe("the most a line can send", () => {
  it("is what the location has", () => {
    variant.allow_backorder = false
    expect(most()).toBe(2)
  })

  it("is all of it for what sells without stock", () => {
    variant.allow_backorder = true
    expect(most()).toBe(5)
  })
})
