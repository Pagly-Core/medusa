import { isOrderPaid, MANUAL_PAYMENT_PROVIDER_ID, PaidOrder } from "../order-paid";

const order = (over: Partial<PaidOrder> = {}): PaidOrder => ({
  status: "pending",
  currency_code: "uyu",
  total: 100,
  credit_line_total: 0,
  payment_collections: [],
  ...over,
});

const paidWith = (payment: Record<string, unknown> = {}) => [
  {
    payments: [
      { provider_id: "pp_card", amount: 100, canceled_at: null, captures: [], refunds: [], ...payment },
    ],
  },
];

/** An order worth `total` before its credit lines, as core reads it with them. */
const withLines = (
  total: number,
  lines: [amount: number, reference: string, reference_id?: string][],
  over: Partial<PaidOrder> = {}
): PaidOrder => {
  const credit = lines.reduce((sum, [amount]) => sum + amount, 0);
  return order({
    total: total - credit,
    credit_line_total: credit,
    credit_lines: lines.map(([amount, reference, reference_id]) => ({ amount, reference, reference_id })),
    ...over,
  });
};

describe("isOrderPaid", () => {
  const captured = (amount: number, refunds: Record<string, unknown>[] = []) =>
    paidWith({ provider_id: MANUAL_PAYMENT_PROVIDER_ID, captures: [{ amount }], refunds });

  it("is false while something is left to pay", () => {
    expect(isOrderPaid(order())).toBe(false);
    expect(isOrderPaid(order({ payment_collections: captured(99.99) }))).toBe(false);
  });

  it("is true once nothing is, or only a fraction of a cent", () => {
    expect(isOrderPaid(order({ total: 0 }))).toBe(true);
    expect(isOrderPaid(order({ payment_collections: captured(105) }))).toBe(true);
    expect(isOrderPaid(order({ payment_collections: captured(99.996) }))).toBe(true);
  });

  it("counts what a card holds, and not what the manual provider authorized", () => {
    expect(isOrderPaid(order({ payment_collections: paidWith() }))).toBe(true);
    expect(
      isOrderPaid(order({ payment_collections: paidWith({ provider_id: MANUAL_PAYMENT_PROVIDER_ID }) }))
    ).toBe(false);
  });

  it("counts a held payment once: neither its captured part twice nor a canceled one", () => {
    expect(isOrderPaid(order({ payment_collections: paidWith({ captures: [{ amount: 50 }] }) }))).toBe(true);
    expect(isOrderPaid(order({ total: 101, payment_collections: paidWith({ captures: [{ amount: 50 }] }) }))).toBe(false);
    expect(isOrderPaid(order({ payment_collections: paidWith({ canceled_at: new Date() }) }))).toBe(false);
  });

  it("is false for a canceled order, a draft, or one whose total nobody could read", () => {
    const paid = { payment_collections: captured(100) };
    expect(isOrderPaid(order(paid))).toBe(true);
    expect(isOrderPaid(order({ ...paid, status: "canceled" }))).toBe(false);
    expect(isOrderPaid(order({ ...paid, canceled_at: new Date() }))).toBe(false);
    expect(isOrderPaid(order({ ...paid, is_draft_order: true }))).toBe(false);
    expect(isOrderPaid(order({ ...paid, total: null }))).toBe(false);
    expect(isOrderPaid(order({ ...paid, credit_line_total: undefined }))).toBe(false);
  });

  describe("with money that went back", () => {
    const refunded = (amount: number, over: Record<string, unknown> = {}) => captured(100, [{ amount, ...over }]);

    it("doesn't count it, whatever core wrote for it on the order", () => {
      expect(isOrderPaid(withLines(100, [[100, "payment_collection"]], { payment_collections: refunded(100) }))).toBe(false);
      expect(isOrderPaid(withLines(100, [], { payment_collections: refunded(1) }))).toBe(false);
    });

    // Core names the line by the reason, whose words the team can change later.
    it.each([
      ["its words", "Regret", "regret", { label: "Regret", code: "regret" }],
      ["its code, its words changed since", "Regret", "regret", { label: "Changed", code: "regret" }],
      ["its words, its code changed since", "Regret", "regret", { label: "Regret", code: "other" }],
      ["words that name another credit too", "store-credit", "regret", { label: "store-credit", code: "regret" }],
    ])("knows core's line by its reason: %s", (_, reference, id, refund_reason) => {
      expect(
        isOrderPaid(withLines(100, [[100, reference, id]], { payment_collections: refunded(100, { refund_reason }) }))
      ).toBe(false);
    });

    it("still counts the store credit spent beside a reason of that name", () => {
      const payment_collections = captured(100, [{ amount: 50, refund_reason: { label: "store-credit", code: "sc" } }]);
      expect(isOrderPaid(withLines(100, [[50, "store-credit", "acc_1"], [50, "store-credit", "sc"]], { payment_collections }))).toBe(true);
    });

    it("takes off what went back in store credit or by hand", () => {
      const payment_collections = captured(100);
      expect(isOrderPaid(withLines(60, [[-40, "refund"]], { payment_collections }))).toBe(true);
      expect(isOrderPaid(withLines(61, [[-40, "refund"]], { payment_collections }))).toBe(false);
      expect(isOrderPaid(withLines(61, [[-40, "pagly_return_by_hand"]], { payment_collections }))).toBe(false);
      expect(isOrderPaid(withLines(61, [[-40, "someone's own"]], { payment_collections }))).toBe(false);
    });
  });

  it("counts gift cards, store credit and a credit the team gave", () => {
    expect(isOrderPaid(withLines(100, [[60, "gift-card"], [40, "store-credit"]]))).toBe(true);
    expect(isOrderPaid(withLines(100, [[60, "gift-card"], [40, "a present"]]))).toBe(true);
    expect(isOrderPaid(withLines(100, [[60, "gift-card"], [39, "a present"]]))).toBe(false);
  });

  describe("with the lines a return writes", () => {
    const gift = (total: number) => ({ total, is_giftcard: true });

    it("counts none of them as a payment", () => {
      for (const reference of [
        "pagly_return_taken_off",
        "pagly_return_ahead",
        "pagly_return_kept",
        "pagly_return_by_hand",
        "pagly_order_cancelled",
      ]) {
        expect(isOrderPaid(withLines(100, [[100, reference]]))).toBe(false);
      }
    });

    it("doesn't take a refund's own line for the money it gave back, undone or not", () => {
      const refunded = { payment_collections: captured(100, [{ amount: 100 }]) };
      const ahead: [number, string, string] = [100, "pagly_return_ahead", "ref_1"];
      expect(isOrderPaid(withLines(100, [ahead], refunded))).toBe(false);
      expect(isOrderPaid(withLines(100, [ahead, [-100, "pagly_return_ahead", "ref_1:undone"]], refunded))).toBe(false);
      // Nor against what did pay.
      expect(isOrderPaid(withLines(100, [[-100, "pagly_return_ahead"]], { payment_collections: captured(100) }))).toBe(true);
    });

    it("counts none it doesn't know as a payment, and takes off what one gives back", () => {
      expect(isOrderPaid(withLines(100, [[100, "pagly_new"]]))).toBe(false);
      const payment_collections = captured(100);
      expect(isOrderPaid(withLines(100, [[100, "pagly_new"], [-100, "pagly_new"]], { payment_collections }))).toBe(true);
      expect(isOrderPaid(withLines(61, [[-40, "pagly_new"]], { payment_collections }))).toBe(false);
      // One doesn't make up for what another gave back.
      expect(isOrderPaid(withLines(61, [[-40, "refund"], [40, "pagly_new"]], { payment_collections }))).toBe(false);
      expect(isOrderPaid(withLines(61, [[-40, "pagly_new"], [40, "pagly_newer"]], { payment_collections }))).toBe(false);
    });

    it("asks nothing for the shipping given back, nor for what the store covers", () => {
      const payment_collections = captured(100);
      for (const reference of ["pagly_return_shipping", "pagly_return_covered"]) {
        expect(isOrderPaid(withLines(130, [[30, reference]], { payment_collections, items: [gift(100)] }))).toBe(true);
        expect(isOrderPaid(withLines(131, [[30, reference]], { payment_collections, items: [gift(100)] }))).toBe(false);
        // Undone since.
        expect(
          isOrderPaid(withLines(130, [[30, reference], [-30, reference]], { payment_collections, items: [gift(100)] }))
        ).toBe(false);
      }
    });

    it("always asks for the gift cards themselves", () => {
      const items = [gift(100), { total: 20, is_giftcard: false }];
      expect(isOrderPaid(withLines(120, [[120, "pagly_return_covered"]], { items }))).toBe(false);
      expect(isOrderPaid(withLines(120, [[120, "pagly_return_covered"]], { items, payment_collections: captured(100) }))).toBe(true);
    });
  });
});
