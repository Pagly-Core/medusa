import StoreCreditService from "../service"

/**
 * An amount taken from an account is in the account's currency. Who takes it
 * says which one it means, and the ledger takes nothing when they differ: 100
 * pesos would pay for 100 dollars.
 */
describe("debiting an account in a currency", () => {
  const accounts: Record<string, { id: string; currency_code: string }> = {
    sca_uyu: { id: "sca_uyu", currency_code: "uyu" },
    sca_usd: { id: "sca_usd", currency_code: "USD" },
  }
  const created: any[] = []
  const service = Object.assign(Object.create(StoreCreditService.prototype), {
    lockAccountsForUpdate_: jest.fn(async () => undefined),
    retrieveStoreCreditAccount: jest.fn(async (id: string) => accounts[id]),
    retrieveAccountStats: jest.fn(async ({ account_id }) => ({
      id: account_id,
      balance: 100,
    })),
    accountTransactionService_: {
      create: jest.fn(async (row: unknown) => {
        created.push(row)
        return row
      }),
    },
  })
  const debit = (account_id: string, currency_code?: string) =>
    service.debitAccounts_(
      [{ account_id, amount: 40, currency_code, reference: "cart", reference_id: "cart_1" }],
      { transactionManager: { flush: async () => undefined } }
    )

  beforeEach(() => {
    created.length = 0
  })

  it("takes it in the account's, however it is written", async () => {
    await debit("sca_uyu", "uyu")
    await debit("sca_usd", "usd")
    expect(created.map(({ account_id }) => account_id)).toEqual(["sca_uyu", "sca_usd"])
  })

  it("takes nothing in another", async () => {
    await expect(debit("sca_uyu", "usd")).rejects.toMatchObject({
      code: "credits_changed",
      message:
        "Store credit in uyu can't pay an amount in usd (payment.credits:credits_changed)",
    })
    expect(created).toEqual([])
  })

  it("takes it as before when nobody says the currency", async () => {
    await debit("sca_uyu")
    expect(created).toHaveLength(1)
  })
})
