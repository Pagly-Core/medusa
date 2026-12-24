import { createContainer } from "@medusajs/framework/awilix"
import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { reuseCartDebitsStep, wantedDebitsOf } from "../confirm-cart-credit-lines"

describe("the debits a cart's credit lines call for", () => {
  it("are in the cart's currency, on each card's account or the saldo's own", () => {
    const cart = {
      id: "cart_1",
      currency_code: "usd",
      credit_lines: [
        { reference: "gift-card", reference_id: "gc_1", amount: 5 },
        { reference: "store-credit", reference_id: "sca_saldo", amount: 7 },
        { reference: "refund", reference_id: "x", amount: 9 },
      ],
    }
    const common = { currency_code: "usd", reference: "cart", reference_id: "cart_1" }
    expect(wantedDebitsOf(cart, { gc_1: "sca_card" })).toEqual([
      { ...common, account_id: "sca_card", amount: 5, note: "Gift card usage" },
      { ...common, account_id: "sca_saldo", amount: 7, note: "Store credit usage" },
    ])
  })
})

describe("a debit left from an earlier attempt", () => {
  const listAccountTransactions = jest.fn(async () => [
    { id: "sctx_1", account_id: "sca_uyu", amount: 100, metadata: null },
  ])
  const reuse = async (currency_code: string) => {
    const container = createContainer() as any
    container.register("store_credit", {
      resolve: () => ({
        listAccountTransactions,
        listStoreCreditAccounts: async () => [
          { id: "sca_uyu", currency_code: "uyu" },
        ],
      }),
    })
    const workflow = createWorkflow(`reuse-${currency_code}`, () =>
      new WorkflowResponse(
        reuseCartDebitsStep({
          cart_id: "cart_1",
          debits: [
            { account_id: "sca_uyu", amount: 100, currency_code, reference: "cart", reference_id: "cart_1", note: "Store credit usage" },
          ],
        })
      )
    )
    return (await workflow(container).run({ input: {} })).result as any
  }

  it("pays again in the account's currency", async () => {
    expect((await reuse("uyu")).reused).toHaveLength(1)
  })

  it("never pays the same number in another", async () => {
    await expect(reuse("usd")).rejects.toMatchObject({
      message: "Store credit in uyu can't pay an amount in usd",
    })
  })
})
