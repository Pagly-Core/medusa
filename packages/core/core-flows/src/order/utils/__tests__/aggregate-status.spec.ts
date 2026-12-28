import {
  MathBN,
  MEDUSA_DEFAULT_CURRENCY_EPSILON,
} from "@medusajs/framework/utils"
import {
  getLastFulfillmentStatus,
  getLastPaymentStatus,
  setStatuses,
  withoutTotal,
  withoutUnasked,
  withStatusFields,
} from "../aggregate-status"

describe("Aggregate Order Status", () => {
  it("should return aggregated payment collection status", () => {
    expect(
      getLastPaymentStatus({
        payment_collections: [],
      } as any)
    ).toEqual("not_paid")

    expect(
      getLastPaymentStatus({
        payment_collections: [{ status: "not_paid" }],
      } as any)
    ).toEqual("not_paid")

    expect(
      getLastPaymentStatus({
        payment_collections: [{ status: "not_paid" }, { status: "awaiting" }],
      } as any)
    ).toEqual("awaiting")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "requires_action" },
          { status: "refunded" },
          { status: "refunded" },
          { status: "captured" },
          { status: "captured" },
          { status: "canceled" },
          { status: "authorized" },
        ],
      } as any)
    ).toEqual("requires_action")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "awaiting" },
          { status: "awaiting" },
          { status: "canceled" },
          { status: "awaiting" },
        ],
      } as any)
    ).toEqual("awaiting")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized" },
          { status: "authorized" },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("authorized")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "awaiting" },
          { status: "authorized" },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("partially_authorized")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          {
            status: "authorized",
            refunded_amount: 10,
            captured_amount: 10,
            amount: 10,
          },
          {
            status: "authorized",
            refunded_amount: 5,
            captured_amount: 10,
            amount: 10,
          },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("partially_refunded")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized", captured_amount: 10, amount: 10 },
          { status: "authorized", refunded_amount: 10, amount: 10 },
          { status: "authorized", refunded_amount: 10, amount: 10 },
          { status: "authorized" },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("partially_refunded")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          {
            status: "authorized",
            captured_amount: 10,
            refunded_amount: 10,
            amount: 10,
          },
          {
            status: "authorized",
            captured_amount: 10,
            refunded_amount: MathBN.sub(10, MEDUSA_DEFAULT_CURRENCY_EPSILON),
            amount: 10,
          },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("refunded")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized", captured_amount: 10, amount: 10 },
          { status: "authorized", captured_amount: 12, amount: 12 },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("captured")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized", captured_amount: 0, amount: 0 },
          { status: "authorized", captured_amount: 12, amount: 12 },
          { status: "canceled" },
        ],
      } as any)
    ).toEqual("captured")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized", captured_amount: 10, amount: 10 },
          { status: "authorized", captured_amount: 5, amount: 10 },
        ],
      } as any)
    ).toEqual("partially_captured")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized", captured_amount: 10, amount: 10 },
          { status: "authorized", captured_amount: 10, amount: 10 },
          { status: "authorized" },
        ],
      } as any)
    ).toEqual("partially_captured")

    expect(
      getLastPaymentStatus({
        payment_collections: [
          { status: "authorized", captured_amount: 10, amount: 10 },
          { status: "authorized", captured_amount: 12, amount: 12 },
        ],
      } as any)
    ).toEqual("captured")

    expect(
      getLastPaymentStatus({
        payment_collections: [{ status: "canceled" }, { status: "canceled" }],
      } as any)
    ).toEqual("canceled")
  })

  it("should return aggregated fulfillment status", () => {
    expect(
      getLastFulfillmentStatus({
        fulfillments: [],
      } as any)
    ).toEqual("not_fulfilled")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [{ created_at: new Date() }],
      } as any)
    ).toEqual("not_fulfilled")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [{ created_at: new Date() }, { packed_at: new Date() }],
      } as any)
    ).toEqual("partially_fulfilled")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [{ packed_at: new Date() }, { packed_at: new Date() }],
      } as any)
    ).toEqual("fulfilled")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [{ shipped_at: new Date() }, { packed_at: new Date() }],
      } as any)
    ).toEqual("partially_shipped")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [{ shipped_at: new Date() }, { shipped_at: new Date() }],
      } as any)
    ).toEqual("shipped")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [
          { shipped_at: new Date() },
          { delivered_at: new Date() },
        ],
      } as any)
    ).toEqual("partially_delivered")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [
          { delivered_at: new Date() },
          { delivered_at: new Date() },
        ],
      } as any)
    ).toEqual("delivered")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [
          { delivered_at: new Date() },
          { canceled_at: new Date() },
        ],
      } as any)
    ).toEqual("delivered")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [{ shipped_at: new Date() }, { canceled_at: new Date() }],
      } as any)
    ).toEqual("shipped")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [
          { packed_at: new Date() },
          { shipped_at: new Date() },
          { canceled_at: new Date() },
        ],
      } as any)
    ).toEqual("partially_shipped")

    expect(
      getLastFulfillmentStatus({
        fulfillments: [
          { canceled_at: new Date() },
          { canceled_at: new Date() },
        ],
      } as any)
    ).toEqual("canceled")
  })

  // Pagly: an order nothing is left to pay of has no payment collection.
  describe("an order with no payment collection", () => {
    const status = (order: Record<string, unknown>) =>
      getLastPaymentStatus({
        status: "pending",
        currency_code: "uyu",
        payment_collections: [],
        ...order,
      } as any)

    it("is paid when nothing is left to pay", () => {
      // A gift card paid it whole, or a promotion made it free.
      expect(status({ total: 0 })).toEqual("captured")
      expect(status({ total: { value: "0" } })).toEqual("captured")
      // A total keeps fractions of a cent nobody can pay.
      expect(status({ total: 0.0004 })).toEqual("captured")
    })

    it("is not paid while something is left to pay", () => {
      expect(status({ total: 3740 })).toEqual("not_paid")
    })

    it("is not paid when its total wasn't read", () => {
      expect(status({})).toEqual("not_paid")
      expect(status({ total: null })).toEqual("not_paid")
    })

    it("is not paid while it is a draft, or once canceled", () => {
      expect(status({ total: 0, status: "draft" })).toEqual("not_paid")
      expect(status({ total: 0, is_draft_order: true })).toEqual("not_paid")
      expect(status({ total: 0, status: "canceled" })).toEqual("not_paid")
    })
  })

  // Pagly: how `detail` is asked for goes by how the lines are.
  it("reads each line's units beside whole lines, and beside single fields of them", () => {
    const detail = (fields: string[]) =>
      withStatusFields(fields).filter((field) => field.includes("detail"))

    for (const whole of ["*", "items.*", "*items", "items", "+items"]) {
      expect(detail(["id", whole])).toEqual(["items.detail.*"])
    }
    for (const single of ["id", "items.id", "summary"]) {
      expect(detail([single])).toEqual(["items.detail.raw_fulfilled_quantity"])
    }
  })

  it("asks for the lines whole when they are asked by their name alone", () => {
    for (const whole of ["*items", "items", "+items"]) {
      expect(withStatusFields(["id", whole])).toEqual(
        withStatusFields(["id", "items.*"])
      )
    }
  })

  // Pagly: the lines are read for the status, asked for or not.
  describe("the lines read only for the status", () => {
    const left = (fields: string[]) =>
      Object.keys(withoutUnasked({ id: "order_1", items: [] }, fields))

    it("aren't given to who didn't ask for them", () => {
      expect(left(["id"])).toEqual(["id"])
      expect(left(["id", "*items"])).toEqual(["id", "items"])
      expect(left(["id", "+items.title"])).toEqual(["id", "items"])
    })

    it("are given to who asked for everything", () => {
      expect(left(["*"])).toEqual(["id", "items"])
    })
  })

  // Pagly: the total is read apart, for the orders whose status goes by it.
  describe("the total read only for the status", () => {
    const order = (over: Record<string, unknown> = {}) =>
      ({
        id: "order_1",
        status: "pending",
        currency_code: "uyu",
        fulfillments: [],
        payment_collections: [],
        ...over,
      } as any)

    it("is needed with no payment collection and no total", () => {
      expect(
        withoutTotal([
          order(),
          order({ id: "order_2", payment_collections: [] }),
        ])
      ).toEqual(["order_1", "order_2"])
      expect(
        withoutTotal([
          order({ total: 0 }),
          order({ payment_collections: [{ status: "not_paid" }] }),
          order({ status: "canceled" }),
          order({ status: "draft" }),
        ])
      ).toEqual([])
    })

    it("says the status, and isn't put on the order", () => {
      const paid = order()
      setStatuses(paid, [{ id: "order_1", total: 0 }])
      expect(paid.payment_status).toEqual("captured")
      expect(paid).not.toHaveProperty("total")

      const owed = order()
      setStatuses(owed, [
        { id: "order_1", total: 10 },
        { id: "order_2", total: 0 },
      ])
      expect(owed.payment_status).toEqual("not_paid")
    })
  })

  // Pagly: a gift card issues itself. Nobody prepares it or sends it.
  describe("an order with gift cards", () => {
    const line = (quantity: number, fulfilled: number, over = {}) => ({
      raw_quantity: { value: String(quantity) },
      detail: { raw_fulfilled_quantity: { value: String(fulfilled) } },
      ...over,
    })
    const card = line(1, 0, { is_giftcard: true })
    const paid = [{ status: "completed", amount: 100, captured_amount: 100 }]

    it("has all of it sent once the rest is", () => {
      const at = (over: Record<string, unknown>) =>
        getLastFulfillmentStatus({
          items: [line(7, 7), card],
          fulfillments: [{ packed_at: new Date(), ...over }],
          payment_collections: paid,
        } as any)

      expect(at({})).toEqual("fulfilled")
      expect(at({ shipped_at: new Date() })).toEqual("shipped")
      expect(at({ delivered_at: new Date() })).toEqual("delivered")
    })

    it("still waits for a product nobody sent", () => {
      expect(
        getLastFulfillmentStatus({
          items: [line(2, 1), card],
          fulfillments: [{ shipped_at: new Date() }],
          payment_collections: paid,
        } as any)
      ).toEqual("partially_shipped")
      expect(
        getLastFulfillmentStatus({
          items: [line(2, 0), card],
          fulfillments: [],
          payment_collections: paid,
        } as any)
      ).toEqual("not_fulfilled")
    })

    it("is delivered once paid when it has nothing else", () => {
      const only = (over: Record<string, unknown>) =>
        getLastFulfillmentStatus({
          status: "pending",
          items: [card],
          fulfillments: [],
          payment_collections: paid,
          ...over,
        } as any)

      expect(only({})).toEqual("delivered")
      // Paid whole with another gift card.
      expect(only({ payment_collections: [], total: 0 })).toEqual("delivered")
      expect(
        only({ payment_collections: [{ status: "not_paid", amount: 100 }] })
      ).toEqual("not_fulfilled")
      expect(
        only({
          payment_collections: [
            { status: "completed", amount: 100, captured_amount: 40 },
          ],
        })
      ).toEqual("not_fulfilled")
      expect(only({ status: "canceled" })).toEqual("not_fulfilled")
    })
  })
})
