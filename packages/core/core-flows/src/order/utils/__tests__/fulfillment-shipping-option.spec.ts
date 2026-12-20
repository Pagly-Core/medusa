import { MedusaError } from "@medusajs/framework/utils"
import { fulfillmentShippingOptionId } from "../fulfillment-shipping-option"

describe("fulfillmentShippingOptionId", () => {
  it("uses the option named in the request first", () => {
    expect(
      fulfillmentShippingOptionId({
        input: { shipping_option_id: "so_request" },
        order: { shipping_methods: [{ shipping_option_id: "so_order" }] },
      })
    ).toBe("so_request")
  })

  it("falls back to the order's shipping method", () => {
    expect(
      fulfillmentShippingOptionId({
        input: {},
        order: { shipping_methods: [{ shipping_option_id: "so_order" }] },
      })
    ).toBe("so_order")
  })

  it.each([
    ["no shipping methods", { shipping_methods: [] }],
    ["shipping methods undefined", {}],
    ["a method with no option", { shipping_methods: [{ shipping_option_id: null }] }],
  ])("refuses with INVALID_DATA when neither names one (%s)", (_, order) => {
    let error: unknown
    try {
      fulfillmentShippingOptionId({ input: {}, order: order as any })
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(MedusaError)
    expect((error as MedusaError).type).toBe(MedusaError.Types.INVALID_DATA)
    expect((error as MedusaError).message).toMatch(/shipping option/i)
  })
})
