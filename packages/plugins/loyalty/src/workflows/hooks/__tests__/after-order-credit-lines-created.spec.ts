jest.mock("@medusajs/medusa/core-flows", () => ({
  createOrderCreditLinesWorkflow: {
    hooks: { creditLinesCreated: jest.fn() },
  },
}))

jest.mock("../../orders/workflows/refund-credit-lines", () => ({
  refundCreditLinesWorkflow: Object.assign(jest.fn(), { run: jest.fn(async () => ({ result: [] })) }),
}))

import { createOrderCreditLinesWorkflow } from "@medusajs/medusa/core-flows"
import "../after-order-credit-lines-created"

describe("refunding an order's new credit lines to store credit", () => {
  it("registers no undo: the hook is the workflow's last step, so nothing after it can roll it back", () => {
    const registration = ((createOrderCreditLinesWorkflow.hooks as any).creditLinesCreated as jest.Mock).mock.calls[0]

    expect(registration).toHaveLength(1)
  })
})
