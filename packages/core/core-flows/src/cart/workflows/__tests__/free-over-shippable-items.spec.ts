import { calculateShippingOptionsPricesWorkflow } from "../../../fulfillment/workflows/calculate-shipping-options-prices"
import { listShippingOptionsForCartWorkflow } from "../list-shipping-options-for-cart"
import { listShippingOptionsForCartWithPricingWorkflow } from "../list-shipping-options-for-cart-with-pricing"
import {
  buildContainer,
  giftCard,
  lamp,
  line,
} from "./__fixtures__/shipping-pricing-container"

/**
 * A free-over price rule (`item_total gte X`) and a carrier's free-over
 * threshold read `item_total` from the pricing context. It must be the total
 * of the lines that ship: a lamp that ships (2.000) and a gift card that
 * doesn't (3.000) count 2.000, not the cart's 5.000.
 */

describe("free shipping over an amount counts only the items that ship", () => {
  describe("listShippingOptionsForCartWorkflow", () => {
    it("prices the options with the items total of the lines that ship", async () => {
      const { container, captured } = buildContainer([lamp, giftCard])

      await listShippingOptionsForCartWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      expect(captured.pricingContexts).toHaveLength(1)
      expect(captured.pricingContexts[0].item_total).toEqual(2000)
    })

    it("counts nothing when nothing in the cart ships", async () => {
      const { container, captured } = buildContainer([
        giftCard,
        line("gift_card_2", 3000, false, null),
      ])

      await listShippingOptionsForCartWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      expect(captured.pricingContexts[0].item_total).toEqual(0)
    })
  })

  describe("listShippingOptionsForCartWithPricingWorkflow", () => {
    it("prices flat options and asks carriers with the items total of the lines that ship", async () => {
      const { container, captured } = buildContainer([lamp, giftCard])

      await listShippingOptionsForCartWithPricingWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      const flatContexts = captured.pricingContexts.filter(Boolean)
      expect(flatContexts).toHaveLength(1)
      expect(flatContexts[0].item_total).toEqual(2000)

      expect(captured.providerContexts).toHaveLength(1)
      expect(captured.providerContexts[0].item_total).toEqual(2000)
    })
  })

  describe("a cart with items of several shipping profiles", () => {
    // Decision 12 counts every item that ships: a furniture sofa counts toward
    // the threshold of the default profile's options too, while a carrier is
    // still given only the items it ships.
    const sofa = line("sofa", 60000, true, "sp_furniture")
    const candle = line("candle", 1000, true)

    it("counts the items that ship of every profile, and gives a carrier only its own", async () => {
      const { container, captured } = buildContainer([sofa, candle, giftCard])

      await listShippingOptionsForCartWithPricingWorkflow(container).run({
        input: { cart_id: "cart_1" },
      })

      expect(captured.pricingContexts[0].item_total).toEqual(61000)
      expect(captured.providerContexts[0].item_total).toEqual(61000)
      expect(
        captured.providerContexts[0].items.map((item) => item.id)
      ).toEqual(["candle"])
    })

    it("counts them the same in the options list and before a pick", async () => {
      const list = buildContainer([sofa, candle, giftCard])
      await listShippingOptionsForCartWorkflow(list.container).run({
        input: { cart_id: "cart_1" },
      })
      expect(list.captured.pricingContexts[0].item_total).toEqual(61000)

      const pick = buildContainer([sofa, candle, giftCard])
      await calculateShippingOptionsPricesWorkflow(pick.container).run({
        input: {
          cart_id: "cart_1",
          shipping_options: [{ id: "so_carrier", data: {} }],
        },
      })
      expect(pick.captured.providerContexts[0].item_total).toEqual(61000)
    })
  })

  describe("calculateShippingOptionsPricesWorkflow", () => {
    it("asks the carrier with the items total of the lines that ship", async () => {
      const { container, captured } = buildContainer([lamp, giftCard])

      await calculateShippingOptionsPricesWorkflow(container).run({
        input: {
          cart_id: "cart_1",
          shipping_options: [{ id: "so_carrier", data: {} }],
        },
      })

      // Without the cart's totals the lines come back without theirs.
      expect(captured.cartFields).toHaveLength(1)
      expect(captured.cartFields[0]).toEqual(
        expect.arrayContaining(["item_total"])
      )
      expect(captured.providerContexts).toHaveLength(1)
      expect(captured.providerContexts[0].item_total).toEqual(2000)
    })
  })
})
