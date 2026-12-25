import { describe, expect, it } from "vitest"

import {
  getReturnableQuantity,
  getUnitsKeptByClaims,
  getUnitsToReceive,
} from "../rma"

const left = (detail: Record<string, number>, kept?: number) =>
  getReturnableQuantity({ detail } as any, kept)

/**
 * Pagly: the same number core's validation gives (return-item.ts in the order
 * module), so a form never offers what the server refuses.
 */
describe("getReturnableQuantity", () => {
  it("starts from what was sent: the greater of shipped and delivered", () => {
    expect(left({ fulfilled_quantity: 3 })).toBe(0)
    expect(left({ shipped_quantity: 2, delivered_quantity: 0 })).toBe(2)
    expect(left({ shipped_quantity: 2, delivered_quantity: 3 })).toBe(3)
  })

  it("takes a line that doesn't ship as sent once it is prepared", () => {
    const detail = { fulfilled_quantity: 2, shipped_quantity: 0 }

    expect(
      getReturnableQuantity({ detail, requires_shipping: false } as any)
    ).toBe(2)
    expect(
      getReturnableQuantity({ detail, requires_shipping: true } as any)
    ).toBe(0)
  })

  it("takes off what is on its way back, back, and damaged", () => {
    expect(
      left({
        shipped_quantity: 5,
        return_requested_quantity: 1,
        return_received_quantity: 1,
        return_dismissed_quantity: 1,
        written_off_quantity: 1,
      })
    ).toBe(2)
  })

  it("takes off what a claim left with the customer, besides what came back", () => {
    expect(left({ shipped_quantity: 3, written_off_quantity: 1 }, 1)).toBe(2)
    expect(
      left(
        {
          shipped_quantity: 3,
          written_off_quantity: 1,
          return_received_quantity: 2,
        },
        1
      )
    ).toBe(0)
  })

  it("counts once a unit a claim wrote off and got back", () => {
    expect(
      left({
        shipped_quantity: 3,
        written_off_quantity: 2,
        return_received_quantity: 2,
      })
    ).toBe(1)
  })
})

describe("getUnitsKeptByClaims", () => {
  const claim = (quantity: number, over: Record<string, unknown> = {}) => ({
    canceled_at: null,
    claim_items: [{ item_id: "item_1", quantity }],
    ...over,
  })
  const made = (quantity: number, canceled_at: string | null = null) => ({
    return: { canceled_at, items: [{ item_id: "item_1", quantity }] },
  })
  const kept = (...claims: any[]) => getUnitsKeptByClaims(claims).item_1 ?? 0

  it("are those written off and not asked back", () => {
    expect(kept()).toBe(0)
    expect(kept(claim(2))).toBe(2)
    expect(kept(claim(2, made(2)))).toBe(0)
    expect(kept(claim(2, made(1)))).toBe(1)
    expect(kept(claim(2, made(2, "2026-12-23")))).toBe(2)
  })

  it("add up over the claims, and leave out canceled ones and what they sent", () => {
    expect(kept(claim(1), claim(1, made(2)))).toBe(1)
    expect(kept(claim(2, { canceled_at: "2026-12-23" }))).toBe(0)
    expect(
      kept({
        claim_items: [
          { item_id: "item_1", quantity: 1 },
          { item_id: "item_1", quantity: 5, is_additional_item: true },
        ],
      })
    ).toBe(1)
  })
})

describe("getUnitsToReceive", () => {
  it("is what is left of each line, whatever rows it has", () => {
    expect(
      getUnitsToReceive([
        { item_id: "a", quantity: 3, received_quantity: 1 },
        { item_id: "b", quantity: 1, received_quantity: 0 },
        { item_id: "b", quantity: 2, received_quantity: 1 },
        { item_id: "c", quantity: 2, received_quantity: 2 },
      ] as any)
    ).toEqual({ a: 2, b: 2, c: 0 })
  })
})
