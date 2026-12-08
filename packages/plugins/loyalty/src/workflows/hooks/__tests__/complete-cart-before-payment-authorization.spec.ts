jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: {
    hooks: { beforePaymentAuthorization: jest.fn() },
  },
}))

const cancel = jest.fn()

jest.mock("../../carts/workflows/confirm-cart-credit-lines", () => ({
  confirmCartCreditLinesWorkflow: Object.assign(
    jest.fn(() => ({ cancel })),
    {
      run: jest.fn(async () => ({
        result: [
          { id: "sctx_card", account_id: "sca_card", amount: 5 },
          { id: "sctx_saldo", account_id: "sca_saldo", amount: 7 },
        ],
      })),
    }
  ),
}))

import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { confirmCartCreditLinesWorkflow } from "../../carts/workflows/confirm-cart-credit-lines"
import "../complete-cart-before-payment-authorization"

const [invoke, compensate] = (
  (completeCartWorkflow.hooks as any).beforePaymentAuthorization as jest.Mock
).mock.calls[0] as [
  (data: unknown, context: unknown) => Promise<{ compensateInput: unknown }>,
  (input: unknown, context: unknown) => Promise<void>
]
const run = confirmCartCreditLinesWorkflow.run as unknown as jest.Mock

/** A step context whose store credit module records what it deletes. */
const contextWith = () => {
  const storeCredit = {
    deleteTransactions: jest.fn(async () => undefined),
    releaseCartDebits: jest.fn(async () => []),
  }
  return {
    storeCredit,
    context: {
      container: {
        resolve: (key: string) => {
          if (key !== "store_credit") {
            throw new Error(`Nothing registered as ${key}`)
          }
          return storeCredit
        },
      },
      transactionId: "auto-complete-cart",
    },
  }
}

describe("the gift card and saldo parts a completion confirms before the charge", () => {
  beforeEach(() => {
    run.mockClear()
    cancel.mockClear()
  })

  it("debits the cart's credit lines before the charge", async () => {
    const { context } = contextWith()

    await invoke({ input: { id: "cart_1" } }, context)

    expect(run).toHaveBeenCalledWith(expect.objectContaining({ input: { cart_id: "cart_1" } }))
  })

  it("gives each part back when the charge fails, by undoing exactly the debits it made", async () => {
    const { context, storeCredit } = contextWith()
    const response = await invoke({ input: { id: "cart_1" } }, context)

    await compensate(response.compensateInput, context)

    // Only this cart's debits, by id: never a ledger row of anything else.
    expect(storeCredit.releaseCartDebits).toHaveBeenCalledTimes(1)
    // A debit held for a charge that has no final answer yet (a timeout, a 3DS owed) stays: it is given back only
    // on the provider's final failure, and a late success places the order with it.
    expect(storeCredit.releaseCartDebits).toHaveBeenCalledWith("cart_1", ["sctx_card", "sctx_saldo"], { keepHeld: true })
    expect(storeCredit.deleteTransactions).not.toHaveBeenCalled()
    // Never by cancelling the finished sub-workflow: its transaction isn't kept once it ends, so the cancel threw and
    // the debits stayed.
    expect(cancel).not.toHaveBeenCalled()
  })

  it("undoes nothing when the cart had no gift card or saldo to debit", async () => {
    run.mockResolvedValueOnce({ result: [] })
    const { context, storeCredit } = contextWith()
    const response = await invoke({ input: { id: "cart_1" } }, context)

    await compensate(response.compensateInput, context)

    expect(storeCredit.releaseCartDebits).not.toHaveBeenCalled()
    expect(storeCredit.deleteTransactions).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
  })
})
