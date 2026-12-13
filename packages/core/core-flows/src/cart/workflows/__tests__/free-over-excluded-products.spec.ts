import { calculateShippingOptionsPricesWorkflow } from "../../../fulfillment/workflows/calculate-shipping-options-prices"
import { listShippingOptionsForCartWorkflow } from "../list-shipping-options-for-cart"
import { listShippingOptionsForCartWithPricingWorkflow } from "../list-shipping-options-for-cart-with-pricing"
import { buildContainer, line } from "./__fixtures__/shipping-pricing-container"

/**
 * Products the store leaves out of free shipping (Settings › Envíos, the
 * merchant's pick 2026-12-13) don't count toward the amount: a free-over
 * price rule and a carrier's threshold read the rest of the cart. A sofa
 * (60.000) left out and a T-shirt (4.000) count 4.000.
 */

const sofa = line("sofa", 60000, true)
const tshirt = line("tshirt", 4000, true)
const storeMetadata = {
  free_shipping: {
    amount: 3000,
    currency_code: "uyu",
    except_product_ids: ["prod_sofa"],
  },
}

describe("free shipping over an amount leaves out the products the store excludes", () => {
  it("reads two stores at most, in every workflow, to tell one store from several", async () => {
    const runs = [
      (container: any) =>
        listShippingOptionsForCartWorkflow(container).run({ input: { cart_id: "cart_1" } }),
      (container: any) =>
        listShippingOptionsForCartWithPricingWorkflow(container).run({ input: { cart_id: "cart_1" } }),
      (container: any) =>
        calculateShippingOptionsPricesWorkflow(container).run({
          input: {
            cart_id: "cart_1",
            shipping_options: [{ id: "so_carrier", data: {} }],
          },
        }),
    ]

    for (const run of runs) {
      const { container, graph } = buildContainer([sofa, tshirt], { storeMetadata })
      await run(container)
      const storeReads = graph.mock.calls.filter(([query]: any[]) => query.entity === "store")
      expect(storeReads).toHaveLength(1)
      expect(storeReads[0][0].pagination).toEqual({ take: 2, skip: 0 })
    }
  })

  it("in the options list", async () => {
    const { container, captured } = buildContainer([sofa, tshirt], { storeMetadata })

    await listShippingOptionsForCartWorkflow(container).run({
      input: { cart_id: "cart_1" },
    })

    expect(captured.entities).toContain("store")
    expect(captured.pricingContexts[0].item_total).toEqual(4000)
  })

  it("when a method is added or repriced, for flat options and carriers", async () => {
    const { container, captured } = buildContainer([sofa, tshirt], { storeMetadata })

    await listShippingOptionsForCartWithPricingWorkflow(container).run({
      input: { cart_id: "cart_1" },
    })

    expect(captured.pricingContexts.filter(Boolean)[0].item_total).toEqual(4000)
    expect(captured.providerContexts[0].item_total).toEqual(4000)
  })

  it("in a carrier's price before a pick", async () => {
    const { container, captured } = buildContainer([sofa, tshirt], { storeMetadata })

    await calculateShippingOptionsPricesWorkflow(container).run({
      input: {
        cart_id: "cart_1",
        shipping_options: [{ id: "so_carrier", data: {} }],
      },
    })

    expect(captured.providerContexts[0].item_total).toEqual(4000)
  })

  it("counts nothing for a cart of only excluded products", async () => {
    const { container, captured } = buildContainer([sofa], { storeMetadata })

    await listShippingOptionsForCartWithPricingWorkflow(container).run({
      input: { cart_id: "cart_1" },
    })

    expect(captured.pricingContexts.filter(Boolean)[0].item_total).toEqual(0)
    expect(captured.providerContexts[0].item_total).toEqual(0)
  })

  it("still gives a carrier the excluded product to price", async () => {
    const { container, captured } = buildContainer([sofa, tshirt], { storeMetadata })

    await listShippingOptionsForCartWithPricingWorkflow(container).run({
      input: { cart_id: "cart_1" },
    })

    expect(captured.providerContexts[0].items.map((item) => item.id)).toEqual([
      "sofa",
      "tshirt",
    ])
  })

  it("counts every product that ships when the store excludes none", async () => {
    const { container, captured } = buildContainer([sofa, tshirt], {
      storeMetadata: { free_shipping: { amount: 3000, currency_code: "uyu" } },
    })

    await listShippingOptionsForCartWorkflow(container).run({
      input: { cart_id: "cart_1" },
    })

    expect(captured.pricingContexts[0].item_total).toEqual(64000)
  })
})
