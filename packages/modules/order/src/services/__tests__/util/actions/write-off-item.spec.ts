import { ChangeActionType } from "@medusajs/framework/utils"
import { VirtualOrder } from "@types"
import { calculateOrderChange } from "../../../../utils"

describe("Action: Write Off Item and Reinstate Item", function () {
  const buildOrder = (
    writtenOffQuantity: number,
    detail: Partial<VirtualOrder["items"][0]["detail"]> = {}
  ): VirtualOrder => ({
    id: "order_1",
    items: [
      {
        id: "item_1",
        quantity: 2,
        unit_price: 10,
        compare_at_unit_price: null,
        order_id: "1",

        detail: {
          quantity: 2,
          order_id: "1",
          delivered_quantity: 2,
          shipped_quantity: 2,
          fulfilled_quantity: 2,
          return_requested_quantity: 0,
          return_received_quantity: 0,
          return_dismissed_quantity: 0,
          written_off_quantity: writtenOffQuantity,
          ...detail,
        },
      },
    ],
    shipping_methods: [],
    credit_lines: [],
    total: 20,
  })

  const writeOff = (quantity: number) => ({
    action: ChangeActionType.WRITE_OFF_ITEM,
    reference_id: "claim_1",
    details: { reference_id: "item_1", quantity },
  })

  const reinstate = (quantity: number) => ({
    action: ChangeActionType.REINSTATE_ITEM,
    reference_id: "claim_1",
    details: { reference_id: "item_1", quantity },
  })

  it("should write off up to the quantity not yet written off", function () {
    const changes = calculateOrderChange({
      order: buildOrder(1),
      actions: [writeOff(1)],
    })

    expect(
      JSON.parse(JSON.stringify(changes.order.items[0].detail))
    ).toEqual(expect.objectContaining({ written_off_quantity: "2" }))
  })

  it("should not write off an item that was already fully written off", function () {
    expect(() =>
      calculateOrderChange({
        order: buildOrder(2),
        actions: [writeOff(2)],
      })
    ).toThrow("Cannot claim more items than what was ordered.")
  })

  it("should not write off more than the remaining quantity across actions of the same change", function () {
    expect(() =>
      calculateOrderChange({
        order: buildOrder(0),
        actions: [writeOff(2), writeOff(1)],
      })
    ).toThrow("Cannot claim more items than what was ordered.")
  })

  describe("with units on a return", function () {
    const askBack = (quantity: number) => ({
      action: ChangeActionType.RETURN_ITEM,
      reference: "return",
      reference_id: "return_1",
      details: { reference_id: "item_1", quantity },
    })

    /** The most units that can still be written off, of the two. */
    const most = (
      writtenOffQuantity: number,
      detail: Parameters<typeof buildOrder>[1] = {},
      kept = 0,
      before: { action: string }[] = []
    ) =>
      [2, 1].find((quantity) => {
        try {
          calculateOrderChange({
            order: buildOrder(writtenOffQuantity, detail),
            actions: [...before, writeOff(quantity)],
            options: { unitsKeptByClaims: { item_1: kept } },
          })
          return true
        } catch {
          return false
        }
      }) ?? 0

    it("should not write off those on their way back, back, or damaged", function () {
      expect(most(0)).toBe(2)
      expect(most(0, { return_requested_quantity: 1 })).toBe(1)
      expect(most(0, { return_received_quantity: 1 })).toBe(1)
      // A damaged receipt adds to both, and is one unit.
      expect(most(1, { return_dismissed_quantity: 1 })).toBe(1)
      expect(most(0, { return_received_quantity: 2 })).toBe(0)
      expect(
        most(0, { return_requested_quantity: 1, return_received_quantity: 1 })
      ).toBe(0)
    })

    it("should count once a unit that a claim wrote off and asked back", function () {
      expect(most(1, { return_requested_quantity: 1 })).toBe(1)
      expect(most(1, { return_received_quantity: 1 })).toBe(1)
    })

    it("should count one that a claim left with the customer besides one that came back", function () {
      expect(most(1, {}, 1)).toBe(1)
      expect(most(1, { return_received_quantity: 1 }, 1)).toBe(0)
    })

    it("should count once those the same change writes off and asks back, in either order", function () {
      expect(most(0, {}, 0, [askBack(2)])).toBe(2)
      expect(most(0, {}, 0, [askBack(1)])).toBe(2)
      expect(most(0, {}, 0, [writeOff(1), askBack(1)])).toBe(1)
      expect(most(0, {}, 0, [askBack(1), writeOff(1)])).toBe(1)
      expect(most(0, {}, 0, [askBack(2), writeOff(2)])).toBe(0)
    })

    it("should add up those the same change writes off beside one that came back", function () {
      expect(
        most(0, { return_received_quantity: 1 }, 0, [writeOff(1)])
      ).toBe(0)
    })
  })

  it("should not write off a negative quantity", function () {
    expect(() =>
      calculateOrderChange({
        order: buildOrder(0),
        actions: [writeOff(-3)],
      })
    ).toThrow("Quantity to write-off item item_1 must be greater than 0.")
  })

  it("should not reinstate more than the written off quantity", function () {
    expect(() =>
      calculateOrderChange({
        order: buildOrder(1),
        actions: [reinstate(2)],
      })
    ).toThrow("Cannot unclaim more items than what was claimed.")
  })

  it("should not reinstate a negative quantity", function () {
    expect(() =>
      calculateOrderChange({
        order: buildOrder(2),
        actions: [reinstate(-1)],
      })
    ).toThrow("Quantity to reinstate item item_1 must be greater than 0.")
  })

  it("should reinstate up to the written off quantity", function () {
    const changes = calculateOrderChange({
      order: buildOrder(2),
      actions: [reinstate(2)],
    })

    expect(
      JSON.parse(JSON.stringify(changes.order.items[0].detail))
    ).toEqual(expect.objectContaining({ written_off_quantity: "0" }))
  })
})
