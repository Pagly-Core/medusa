import { ChangeActionType } from "@medusajs/framework/utils"
import { OrderChangeEvent, VirtualOrder } from "@types"
import { calculateOrderChange, getUnitsKeptByClaims } from "../../../../utils"

describe("getUnitsKeptByClaims", function () {
  const claim = (quantity: number, over: Record<string, unknown> = {}) => ({
    canceled_at: null,
    claim_items: [{ item_id: "item_1", quantity }],
    ...over,
  })
  const made = (quantity: number, canceled_at: string | null = null) => ({
    return: { canceled_at, items: [{ item_id: "item_1", quantity }] },
  })
  const kept = (...claims: any[]) =>
    Number(getUnitsKeptByClaims(claims).item_1 ?? 0)

  it("are those written off and not asked back", function () {
    expect(kept()).toBe(0)
    expect(kept(claim(2))).toBe(2)
    expect(kept(claim(2, { return: null }))).toBe(2)
    expect(kept(claim(2, made(2)))).toBe(0)
    // Its return was closed with part of them.
    expect(kept(claim(2, made(1)))).toBe(1)
    expect(kept(claim(2, made(2, "2026-12-23")))).toBe(2)
  })

  it("add up over the claims, and never below what one of them kept", function () {
    expect(kept(claim(1), claim(1))).toBe(2)
    // One asked back a unit more than it wrote off.
    expect(kept(claim(1, made(2)))).toBe(0)
    expect(kept(claim(1), claim(1, made(2)))).toBe(1)
  })

  it("leave out canceled claims and what a claim sent", function () {
    expect(kept(claim(2, { canceled_at: "2026-12-23" }))).toBe(0)
    expect(
      kept({
        canceled_at: null,
        claim_items: [
          { item_id: "item_1", quantity: 1 },
          { item_id: "item_1", quantity: 5, is_additional_item: true },
        ],
      })
    ).toBe(1)
  })
})

describe("Action: Return Item", function () {
  const buildOrder = (
    detail: Partial<VirtualOrder["items"][0]["detail"]>,
    line: Partial<VirtualOrder["items"][0]> = {}
  ): VirtualOrder => ({
    id: "order_1",
    items: [
      {
        id: "item_1",
        quantity: 3,
        unit_price: 10,
        compare_at_unit_price: null,
        order_id: "order_1",
        detail: {
          order_id: "order_1",
          quantity: 3,
          fulfilled_quantity: 3,
          shipped_quantity: 3,
          delivered_quantity: 0,
          return_requested_quantity: 0,
          return_received_quantity: 0,
          return_dismissed_quantity: 0,
          written_off_quantity: 0,
          ...detail,
        },
        ...line,
      },
    ],
    shipping_methods: [],
    credit_lines: [],
    total: 30,
  })

  const returnItem = (
    quantity: number,
    over: Partial<OrderChangeEvent> = {}
  ): OrderChangeEvent => ({
    action: ChangeActionType.RETURN_ITEM,
    reference: "return",
    reference_id: "return_1",
    details: { reference_id: "item_1", quantity },
    ...over,
  })

  const writeOff = (quantity: number): OrderChangeEvent => ({
    action: ChangeActionType.WRITE_OFF_ITEM,
    reference_id: "claim_1",
    details: { reference_id: "item_1", quantity },
  })

  const apply = (
    detail: Parameters<typeof buildOrder>[0],
    actions: OrderChangeEvent[],
    kept = 0
  ) =>
    calculateOrderChange({
      order: buildOrder(detail),
      actions,
      options: { unitsKeptByClaims: { item_1: kept } },
    })

  /** The most units that can still be asked back. */
  const most = (detail: Parameters<typeof buildOrder>[0], kept = 0) => {
    let quantity = 0
    while (quantity < 10) {
      try {
        apply(detail, [returnItem(quantity + 1)], kept)
      } catch {
        break
      }
      quantity++
    }
    return quantity
  }

  it("counts the units on their way back, back, and damaged", function () {
    expect(most({})).toBe(3)
    expect(most({ return_requested_quantity: 1 })).toBe(2)
    expect(most({ return_received_quantity: 1 })).toBe(2)
    // A damaged receipt adds to both, and is one unit.
    expect(
      most({ return_dismissed_quantity: 1, written_off_quantity: 1 })
    ).toBe(2)
    expect(
      most({
        return_requested_quantity: 1,
        return_received_quantity: 1,
        return_dismissed_quantity: 1,
        written_off_quantity: 1,
      })
    ).toBe(0)
  })

  it("starts from what was sent: the greater of shipped and delivered", function () {
    expect(most({ shipped_quantity: 1 })).toBe(1)
    expect(most({ shipped_quantity: 1, delivered_quantity: 2 })).toBe(2)
    // A pickup handed over was never shipped.
    expect(most({ shipped_quantity: 0, delivered_quantity: 3 })).toBe(3)
    // Prepared only: it hasn't left.
    expect(most({ shipped_quantity: 0 })).toBe(0)
  })

  it("takes a line that doesn't ship as sent once it is prepared", function () {
    const order = buildOrder(
      { shipped_quantity: 0, fulfilled_quantity: 2 },
      { requires_shipping: false }
    )

    expect(() =>
      calculateOrderChange({ order, actions: [returnItem(2)] })
    ).not.toThrow()
    expect(() =>
      calculateOrderChange({ order, actions: [returnItem(3)] })
    ).toThrow("Cannot request to return more items")
  })

  it("takes off the units the customer kept, besides those that came back", function () {
    expect(most({ written_off_quantity: 1 }, 1)).toBe(2)
    expect(
      most({ written_off_quantity: 1, return_requested_quantity: 2 }, 1)
    ).toBe(0)
    expect(
      most({ written_off_quantity: 1, return_received_quantity: 2 }, 1)
    ).toBe(0)
    expect(most({ written_off_quantity: 3 }, 3)).toBe(0)
  })

  it("counts once a unit that a claim wrote off and that came back", function () {
    expect(
      most({ written_off_quantity: 1, return_requested_quantity: 1 })
    ).toBe(2)
    expect(most({ written_off_quantity: 2, return_received_quantity: 2 })).toBe(
      1
    )
    // Two claimed and asked back, one of them damaged.
    expect(
      most({
        written_off_quantity: 3,
        return_received_quantity: 1,
        return_dismissed_quantity: 1,
      })
    ).toBe(1)
  })

  it("lets a claim ask back the units it writes off, in either order", function () {
    expect(() => apply({}, [writeOff(3), returnItem(3)])).not.toThrow()
    expect(() => apply({}, [returnItem(3), writeOff(3)])).not.toThrow()
  })

  it("keeps a claim from asking back what another one left with the customer", function () {
    expect(() =>
      apply({ written_off_quantity: 2 }, [writeOff(1), returnItem(1)], 2)
    ).not.toThrow()
    expect(() =>
      apply(
        { written_off_quantity: 2 },
        [writeOff(1), returnItem(2, { claim_id: "claim_2" })],
        2
      )
    ).toThrow("Cannot request to return more items")
  })

  it("keeps a claim from asking back more than is left", function () {
    expect(() =>
      apply({ return_received_quantity: 1 }, [writeOff(3), returnItem(3)])
    ).toThrow(
      "Cannot request to return more items than what was sent and hasn't come back for item item_1."
    )
  })

  it("adds up the units asked back in the same change", function () {
    expect(() => apply({}, [returnItem(2), returnItem(1)])).not.toThrow()
    expect(() => apply({}, [returnItem(2), returnItem(2)])).toThrow(
      "Cannot request to return more items than what was sent and hasn't come back for item item_1."
    )
  })
})
