import { isOrderPaid, MANUAL_PAYMENT_PROVIDER_ID, PaidOrder } from "../order-paid";

const order = (over: Partial<PaidOrder> = {}): PaidOrder => ({
  status: "pending",
  currency_code: "uyu",
  summary: { pending_difference: 100 },
  payment_collections: [],
  ...over,
});

const payment = (over: Record<string, unknown> = {}) => [
  {
    payments: [
      { provider_id: "pp_card", amount: 100, canceled_at: null, captures: [], ...over },
    ],
  },
];

describe("isOrderPaid", () => {
  it("is false while something is left to pay", () => {
    expect(isOrderPaid(order())).toBe(false);
    expect(isOrderPaid(order({ summary: { pending_difference: 0.01 } }))).toBe(false);
  });

  it("is true once nothing is, or only a fraction of a cent", () => {
    expect(isOrderPaid(order({ summary: { pending_difference: 0 } }))).toBe(true);
    expect(isOrderPaid(order({ summary: { pending_difference: -5 } }))).toBe(true);
    expect(isOrderPaid(order({ summary: { pending_difference: 0.004 } }))).toBe(true);
  });

  it("counts what a card holds, and not what the manual provider authorized", () => {
    expect(isOrderPaid(order({ payment_collections: payment() }))).toBe(true);
    expect(
      isOrderPaid(order({ payment_collections: payment({ provider_id: MANUAL_PAYMENT_PROVIDER_ID }) }))
    ).toBe(false);
  });

  it("counts a held payment once: neither its captured part nor a canceled one", () => {
    const half = { summary: { pending_difference: 50 } };
    expect(
      isOrderPaid(order({ ...half, payment_collections: payment({ captures: [{ amount: 50 }] }) }))
    ).toBe(true);
    expect(
      isOrderPaid(order({ ...half, payment_collections: payment({ captures: [{ amount: 100 }] }) }))
    ).toBe(false);
    expect(
      isOrderPaid(order({ payment_collections: payment({ canceled_at: new Date() }) }))
    ).toBe(false);
  });

  it("is false for a canceled order, a draft, or one whose total nobody could read", () => {
    const paid = { summary: { pending_difference: 0 } };
    expect(isOrderPaid(order({ ...paid, status: "canceled" }))).toBe(false);
    expect(isOrderPaid(order({ ...paid, canceled_at: new Date() }))).toBe(false);
    expect(isOrderPaid(order({ ...paid, is_draft_order: true }))).toBe(false);
    expect(isOrderPaid(order({ summary: null }))).toBe(false);
  });
});
