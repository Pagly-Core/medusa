import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { listShippingOptionsForCartWorkflow } from "../list-shipping-options-for-cart"
import { listShippingOptionsForCartWithPricingWorkflow } from "../list-shipping-options-for-cart-with-pricing"
import {
  buildContainer,
  giftCard,
  lamp,
} from "./__fixtures__/shipping-pricing-container"

/**
 * The options list and adding a method must price shipping alike. Adding a
 * method has no `setPricingContext` hook, so a handler on the list's must not
 * move the items total the list prices with: the price shown would then not
 * be the price charged. (A workflow hook keeps its handler for the file, so
 * this spec has its own.)
 */
listShippingOptionsForCartWorkflow.hooks.setPricingContext(
  () => new StepResponse({ item_total: 99999, customer_tier: "gold" })
)

describe("the list's setPricingContext hook and the items total", () => {
  it("keeps the items total of the lines that ship, and the hook's other keys", async () => {
    const { container, captured } = buildContainer([lamp, giftCard])

    await listShippingOptionsForCartWorkflow(container).run({
      input: { cart_id: "cart_1" },
    })

    expect(captured.pricingContexts[0]).toEqual(
      expect.objectContaining({ item_total: 2000, customer_tier: "gold" })
    )
  })

  it("prices with the same items total as adding a method does", async () => {
    const list = buildContainer([lamp, giftCard])
    await listShippingOptionsForCartWorkflow(list.container).run({
      input: { cart_id: "cart_1" },
    })

    const add = buildContainer([lamp, giftCard])
    await listShippingOptionsForCartWithPricingWorkflow(add.container).run({
      input: { cart_id: "cart_1" },
    })

    expect(list.captured.pricingContexts[0].item_total).toEqual(
      add.captured.pricingContexts[0].item_total
    )
  })
})
