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
  let runs = 0
  beforeEach(() => jest.clearAllMocks())

  const left = (id: string, held?: string) => ({
    id,
    account_id: "sca_uyu",
    amount: 100,
    metadata: held ? { held_for_payment_session: held } : null,
  })
  const listAccountTransactions = jest.fn(async () => [left("sctx_1")])
  const updateAccountTransactions = jest.fn(async () => undefined)
  const softDeleteAccountTransactions = jest.fn(async () => undefined)
  const reuse = async (currency_code: string) => {
    const container = createContainer() as any
    container.register("store_credit", {
      resolve: () => ({
        listAccountTransactions,
        updateAccountTransactions,
        softDeleteAccountTransactions,
        listStoreCreditAccounts: async () => [
          { id: "sca_uyu", currency_code: "uyu" },
        ],
      }),
    })
    const workflow = createWorkflow(`reuse-${currency_code}-${++runs}`, () =>
      new WorkflowResponse(
        reuseCartDebitsStep({
          cart_id: "cart_1",
          payment_session_ids: ["payses_now"],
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

  it.each([
    ["left by an attempt that ended", undefined],
    ["held for a payment that isn't the cart's now", "payses_before"],
  ])("never pays the same number in another when it was %s", async (_label, held) => {
    listAccountTransactions.mockResolvedValueOnce([left("sctx_1", held)])
    await expect(reuse("usd")).rejects.toMatchObject({ code: "credits_changed" })
    expect(updateAccountTransactions).not.toHaveBeenCalled()
    expect(softDeleteAccountTransactions).not.toHaveBeenCalled()
  })

  it("pays when the cart's own payment holds it: its shopper paid already", async () => {
    listAccountTransactions.mockResolvedValueOnce([
      left("sctx_1", "payses_before"),
      left("sctx_2", "payses_now"),
    ])
    const { reused, to_debit } = await reuse("usd")
    expect(reused.map(({ id }) => id)).toEqual(["sctx_2"])
    expect(to_debit).toEqual([])
  })
})
