import { describe, expect, it } from "vitest"

import { fulfillment, makeOrder, orderItem } from "../../../__fixtures__/order"
import { getLineStates } from "../line-state"

const withItem = (detail: Record<string, number>, over: Record<string, unknown> = {}) => {
  const item = orderItem("item_mug", { detail }) as any
  return { item, order: makeOrder({ items: [item], ...over }) }
}

describe("getLineStates", () => {
  it("says a line still to send is to prepare", () => {
    const { item, order } = withItem({})
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.toPrepare",
        color: "orange",
      },
    ])
  })

  it("says a gift card is delivered once paid, and never to prepare", () => {
    const card = orderItem("item_card", { is_giftcard: true, quantity: 1 }) as any
    const states = (payment_status: string) =>
      getLineStates(card, makeOrder({ items: [card], payment_status }))

    expect(states("captured")).toEqual([
      { key: "orders.lineState.delivered", color: "green" },
    ])
    expect(states("not_paid")).toEqual([])
  })

  it("says a packed line that hasn't left is prepared", () => {
    const { item, order } = withItem({ fulfilled_quantity: 2 })
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.prepared",
        color: "blue",
      },
    ])
  })

  it("says how many of a line left when only some did", () => {
    const { item, order } = withItem({ fulfilled_quantity: 1, shipped_quantity: 1 })
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.partlyShipped",
        color: "orange",
        values: { done: 1, total: 2 },
      },
    ])
  })

  it("says a line left, without a number when the order went in one shipment", () => {
    const { item, order } = withItem(
      { fulfilled_quantity: 2, shipped_quantity: 2 },
      {
        fulfillments: [
          fulfillment("ful_1", {
            shipped_at: "2026-11-21T10:00:00.000Z",
            items: [{ line_item_id: "item_mug", quantity: 2 }],
          }),
        ],
      }
    )
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.shipped",
        color: "green",
      },
    ])
  })

  it("names the shipment a line left in when there are several", () => {
    const { item, order } = withItem(
      { fulfilled_quantity: 2, shipped_quantity: 2 },
      {
        fulfillments: [
          fulfillment("ful_1", {
            shipped_at: "2026-11-21T10:00:00.000Z",
            items: [{ line_item_id: "item_other", quantity: 1 }],
          }),
          fulfillment("ful_2", {
            shipped_at: "2026-11-21T11:00:00.000Z",
            items: [{ line_item_id: "item_mug", quantity: 2 }],
          }),
        ],
      }
    )
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.shippedIn",
        color: "green",
        values: { n: 2 },
      },
    ])
  })

  it("numbers a line's shipment as Envío does, canceled ones included", () => {
    const { item, order } = withItem(
      { fulfilled_quantity: 2, shipped_quantity: 2 },
      {
        fulfillments: [
          fulfillment("ful_1", {
            canceled_at: "2026-11-21T09:00:00.000Z",
            items: [{ line_item_id: "item_mug", quantity: 2 }],
          }),
          fulfillment("ful_2", {
            shipped_at: "2026-11-21T11:00:00.000Z",
            items: [{ line_item_id: "item_mug", quantity: 2 }],
          }),
        ],
      }
    )
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.shippedIn",
        color: "green",
        values: { n: 2 },
      },
    ])
  })

  it("says a line that doesn't ship is done once prepared", () => {
    const item = orderItem("item_ebook", { requires_shipping: false, quantity: 1, detail: { fulfilled_quantity: 1 } }) as any
    expect(getLineStates(item, makeOrder({ items: [item] }))).toEqual([
      {
        key: "orders.lineState.delivered",
        color: "green",
      },
    ])
  })

  it("says a line arrived", () => {
    const { item, order } = withItem({
      fulfilled_quantity: 2,
      shipped_quantity: 2,
      delivered_quantity: 2,
    })
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.delivered",
        color: "green",
      },
    ])
  })

  it("puts a requested return before where the line is", () => {
    const { item, order } = withItem({
      fulfilled_quantity: 2,
      shipped_quantity: 2,
      delivered_quantity: 2,
      return_requested_quantity: 2,
    })
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.returnRequested",
        color: "orange",
      },
    ])
  })

  it("says a line came back", () => {
    const { item, order } = withItem({
      fulfilled_quantity: 2,
      shipped_quantity: 2,
      delivered_quantity: 2,
      return_received_quantity: 2,
    })
    expect(getLineStates(item, order)).toEqual([
      {
        key: "orders.lineState.returned",
        color: "grey",
      },
    ])
  })

  const SENT = { fulfilled_quantity: 3, shipped_quantity: 3, delivered_quantity: 3 }
  const ofThree = (detail: Record<string, number>) => {
    const item = orderItem("item_mug", { quantity: 3, detail }) as any
    return getLineStates(item, makeOrder({ items: [item] }))
  }

  it("says how many are on their way back when only some are", () => {
    expect(ofThree({ ...SENT, return_requested_quantity: 1 })).toEqual([
      {
        key: "orders.lineState.partlyReturning",
        color: "orange",
        values: { done: 1, total: 3 },
      },
    ])
  })

  it("says at once how many came back and how many are on their way", () => {
    expect(
      ofThree({
        ...SENT,
        return_received_quantity: 2,
        return_requested_quantity: 1,
      })
    ).toEqual([
      {
        key: "orders.lineState.partlyReturned",
        color: "grey",
        values: { done: 2, total: 3 },
      },
      {
        key: "orders.lineState.onItsWayBack",
        color: "orange",
        values: { n: 1 },
      },
    ])
  })

  it("counts the damaged ones as returned", () => {
    expect(
      ofThree({
        ...SENT,
        return_received_quantity: 1,
        return_dismissed_quantity: 1,
        written_off_quantity: 1,
      })
    ).toEqual([
      {
        key: "orders.lineState.partlyReturned",
        color: "grey",
        values: { done: 2, total: 3 },
      },
    ])
    expect(
      ofThree({
        ...SENT,
        return_received_quantity: 2,
        return_dismissed_quantity: 1,
        written_off_quantity: 1,
      })
    ).toEqual([{ key: "orders.lineState.returned", color: "grey" }])
  })

  it("doesn't call returned what a claim wrote off and the customer kept", () => {
    expect(ofThree({ ...SENT, written_off_quantity: 1 })).toEqual([
      { key: "orders.lineState.delivered", color: "green" },
    ])
  })

  it("still says what is left to send while some came back", () => {
    expect(
      ofThree({
        fulfilled_quantity: 2,
        shipped_quantity: 2,
        return_received_quantity: 1,
      })
    ).toEqual([
      {
        key: "orders.lineState.partlyReturned",
        color: "grey",
        values: { done: 1, total: 3 },
      },
      {
        key: "orders.lineState.partlyShipped",
        color: "orange",
        values: { done: 2, total: 3 },
      },
    ])
  })

  it("says nothing on a canceled order", () => {
    const { item, order } = withItem({}, { status: "canceled" })
    expect(getLineStates(item, order)).toEqual([])
  })
})
