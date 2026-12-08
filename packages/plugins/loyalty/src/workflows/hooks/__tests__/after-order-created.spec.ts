jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: {
    hooks: { orderCreated: jest.fn() },
  },
}))

const cancel = jest.fn()
const LINKS = [{ order: { order_id: "order_1" }, loyalty: { gift_card_id: "gc_1" } }]

jest.mock("../../orders/workflows/link-gift-cards-to-order", () => ({
  cloneCartGiftCardsToOrderWorkflow: Object.assign(
    jest.fn(() => ({ cancel })),
    { run: jest.fn(async () => ({ result: LINKS })) }
  ),
}))

import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import "../after-order-created"

const [invoke, compensate] = ((completeCartWorkflow.hooks as any).orderCreated as jest.Mock).mock.calls[0] as [
  (data: unknown, context: unknown) => Promise<{ compensateInput: unknown }>,
  (input: unknown, context: unknown) => Promise<void>
]

const contextWith = () => {
  const link = { dismiss: jest.fn(async () => undefined) }
  return {
    link,
    context: {
      container: { resolve: (key: string) => (key === "link" ? link : undefined) },
      transactionId: "auto-complete-cart",
    },
  }
}

describe("the gift cards a placed order is linked to", () => {
  it("unlinks exactly the links it made when the completion fails after it, never by cancelling the sub-workflow by id", async () => {
    const { link, context } = contextWith()
    const response = await invoke({ order_id: "order_1", cart_id: "cart_1" }, context)

    await compensate(response.compensateInput, context)

    expect(link.dismiss).toHaveBeenCalledWith(LINKS)
    expect(cancel).not.toHaveBeenCalled()
  })
})
