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

  it("takes the order's method that names an option, not just the first", () => {
    expect(
      fulfillmentShippingOptionId({
        input: {},
        order: {
          shipping_methods: [{ shipping_option_id: null }, { shipping_option_id: "so_order" }],
        },
      })
    ).toBe("so_order")
  })

  // Decided 2026-11-23: an order where nothing ships has no shipping method
  // and is fulfilled with a location alone.
  it("answers no option when nothing being fulfilled ships", () => {
    expect(
      fulfillmentShippingOptionId({
        input: { items: [{ id: "oli_taller" }] },
        order: {
          items: [
            { id: "oli_taller", requires_shipping: false },
            { id: "oli_cushion", requires_shipping: true },
          ],
          shipping_methods: [],
        },
      })
    ).toBeNull()
  })

  it("still refuses when one of the items being fulfilled ships", () => {
    expect(() =>
      fulfillmentShippingOptionId({
        input: { items: [{ id: "oli_taller" }, { id: "oli_cushion" }] },
        order: {
          items: [
            { id: "oli_taller", requires_shipping: false },
            { id: "oli_cushion", requires_shipping: true },
          ],
          shipping_methods: [],
        },
      })
    ).toThrow(/shipping option/i)
  })

  it("leaves the order's method out when nothing being fulfilled ships", () => {
    expect(
      fulfillmentShippingOptionId({
        input: { items: [{ id: "oli_taller" }] },
        order: {
          items: [
            { id: "oli_taller", requires_shipping: false },
            { id: "oli_cushion", requires_shipping: true },
          ],
          shipping_methods: [{ shipping_option_id: "so_home" }],
        },
      })
    ).toBeNull()
  })

  it("keeps the request's option when nothing being fulfilled ships", () => {
    expect(
      fulfillmentShippingOptionId({
        input: { shipping_option_id: "so_request", items: [{ id: "oli_taller" }] },
        order: {
          items: [{ id: "oli_taller", requires_shipping: false }],
          shipping_methods: [{ shipping_option_id: "so_home" }],
        },
      })
    ).toBe("so_request")
  })
})
