import { ChangeActionType } from "@medusajs/framework/utils"
import { OrderChangeEvent, VirtualOrder } from "@types"
import { calculateOrderChange } from "../../../../utils"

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
    actions: OrderChangeEvent[]
  ) => calculateOrderChange({ order: buildOrder(detail), actions })

  /** The most units that can still be asked back. */
  const most = (detail: Parameters<typeof buildOrder>[0]) => {
    let quantity = 0
    while (quantity < 10) {
      try {
        apply(detail, [returnItem(quantity + 1)])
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

  it("counts the units a claim wrote off and the customer kept", function () {
    expect(most({ written_off_quantity: 1 })).toBe(2)
    expect(most({ written_off_quantity: 3 })).toBe(0)
  })

  it("counts once a unit that a claim wrote off and that came back", function () {
    expect(
      most({ written_off_quantity: 1, return_requested_quantity: 1 })
    ).toBe(2)
    expect(most({ written_off_quantity: 1, return_received_quantity: 1 })).toBe(
      2
    )
  })

  it("lets a claim ask back the units it writes off, in either order", function () {
    expect(() => apply({}, [writeOff(3), returnItem(3)])).not.toThrow()
    expect(() => apply({}, [returnItem(3), writeOff(3)])).not.toThrow()
    // Written off earlier, asked back by the claim on its own.
    expect(() =>
      apply({ written_off_quantity: 3 }, [
        returnItem(3, { claim_id: "claim_1" }),
      ])
    ).not.toThrow()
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
