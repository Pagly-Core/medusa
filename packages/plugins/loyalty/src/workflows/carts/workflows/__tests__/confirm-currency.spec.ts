import { wantedDebitsOf } from "../confirm-cart-credit-lines"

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
