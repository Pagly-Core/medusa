import createGiftCardHandler from "../create-gift-card";

const locking = { execute: jest.fn() };

/** A store whose order has these lines; it says which fields of the order were read. */
const storeWith = (items: { is_giftcard: boolean }[]) => {
  const read: string[][] = [];
  const modules: Record<string, unknown> = {
    query: {
      graph: async ({ entity, fields }) => {
        switch (entity) {
          case "payment":
            return { data: [{ id: "pay_1", payment_collection_id: "pc_1" }] };
          case "order_payment_collection":
            return { data: [{ order_id: "order_1" }] };
          default:
            read.push(fields);
            return { data: [{ id: "order_1", items }] };
        }
      },
    },
    order: {
      listOrderTransactions: async () => [{ order_id: "order_1" }],
      listOrderCreditLines: async () => [{ order_id: "order_1" }],
    },
    locking,
  };

  return { read, container: { resolve: (name: string) => modules[name] } as any };
};

describe("createGiftCardHandler", () => {
  beforeEach(() => jest.clearAllMocks());

  // Every payment of every order comes here, and an order's totals are slow to read.
  it.each([
    "order.placed",
    "order-edit.confirmed",
    "order.return_received",
    "payment.payment.created",
    "order.order-transaction.created",
    "order.order-credit-line.created",
  ])("only asks an order without gift cards for its lines on %s", async (name) => {
    const { container, read } = storeWith([{ is_giftcard: false }]);

    await createGiftCardHandler({
      event: { name, data: { id: "one", order_id: "order_1" } },
      container,
    } as any);

    expect(read).toEqual([["id", "items.is_giftcard"]]);
    expect(locking.execute).not.toHaveBeenCalled();
  });

  it("goes on with an order that has one", async () => {
    const { container } = storeWith([
      { is_giftcard: false },
      { is_giftcard: true },
    ]);

    await createGiftCardHandler({
      event: { name: "order.placed", data: { id: "order_1" } },
      container,
    } as any);

    expect(locking.execute).toHaveBeenCalledWith(
      "issue-gift-cards:order_1",
      expect.any(Function),
      expect.anything()
    );
  });
});
